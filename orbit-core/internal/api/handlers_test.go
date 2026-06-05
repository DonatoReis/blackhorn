package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/orbit-security/orbit-core/internal/db"
	"github.com/orbit-security/orbit-core/internal/modules"
	"github.com/orbit-security/orbit-core/internal/planner"
	"github.com/orbit-security/orbit-core/internal/tools"
)

func TestStartScanRejectsUnknownScan(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	server := NewServer(Config{
		Version: "test",
		DB:      database,
		DataDir: t.TempDir(),
	})

	for _, path := range []string{
		"/api/v1/scans/missing/start",
		"/api/v1/scans/missing/approve",
	} {
		req := httptest.NewRequest(http.MethodPost, path, bytes.NewBufferString(`{"disabled_modules":["web.httpx"]}`))
		rec := httptest.NewRecorder()

		server.Router().ServeHTTP(rec, req)

		if rec.Code != http.StatusNotFound {
			t.Fatalf("%s returned %d, want %d", path, rec.Code, http.StatusNotFound)
		}
	}
	disabled, err := database.GetDisabledModules(t.Context(), "missing")
	if err != nil {
		t.Fatalf("GetDisabledModules: %v", err)
	}
	if len(disabled) != 0 {
		t.Fatalf("missing scan left disabled module rows: %v", disabled)
	}
}

func TestJSONBodyLimitRejectsOversizedRequests(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	oversizedName := strings.Repeat("x", int(maxJSONBodyBytes)+1)
	body, err := json.Marshal(map[string]string{"name": oversizedName})
	if err != nil {
		t.Fatalf("marshal oversized body: %v", err)
	}
	req := httptest.NewRequest(http.MethodPost, "/api/v1/projects", bytes.NewReader(body))
	rec := httptest.NewRecorder()

	NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()}).Router().ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("oversized body returned %d, want %d: %s", rec.Code, http.StatusBadRequest, rec.Body.String())
	}
}

func TestUpdateRouteNormalizers(t *testing.T) {
	target, arch, version, err := normalizeUpdateManifestParams("aarch64-apple-darwin", "aarch64", "0.1.4+build.1")
	if err != nil {
		t.Fatalf("normalize update manifest params: %v", err)
	}
	if target != "aarch64-apple-darwin" || arch != "aarch64" || version != "0.1.4+build.1" {
		t.Fatalf("normalized params = %q/%q/%q", target, arch, version)
	}

	file, err := normalizeUpdateFileName("BLACKHORN.app.tar.gz.sig")
	if err != nil {
		t.Fatalf("normalize update filename: %v", err)
	}
	if file != "BLACKHORN.app.tar.gz.sig" {
		t.Fatalf("file = %q, want BLACKHORN.app.tar.gz.sig", file)
	}

	for name, args := range map[string][3]string{
		"blank target":     {"   ", "aarch64", "0.1.4"},
		"bad target char":  {"darwin/arm64", "aarch64", "0.1.4"},
		"bad arch char":    {"darwin", "arm\n64", "0.1.4"},
		"bad version char": {"darwin", "aarch64", "0.1.4?token=secret"},
		"long target":      {strings.Repeat("t", maxUpdateRouteTokenLen+1), "aarch64", "0.1.4"},
	} {
		t.Run(name, func(t *testing.T) {
			if _, _, _, err := normalizeUpdateManifestParams(args[0], args[1], args[2]); err == nil {
				t.Fatal("normalizeUpdateManifestParams succeeded, want error")
			}
		})
	}

	for _, raw := range []string{
		"",
		"..",
		"../secret.dmg",
		`..\secret.dmg`,
		".env",
		"BLACKHORN.app.tar.gz?token=secret",
		"BLACKHORN app.tar.gz",
		"BLACKHORN.app.zip",
		strings.Repeat("x", maxUpdateFileNameLen+1) + ".dmg",
	} {
		if _, err := normalizeUpdateFileName(raw); err == nil {
			t.Fatalf("normalizeUpdateFileName(%q) succeeded, want error", raw)
		}
	}
}

func TestUpdateManifestRouteValidatesParamsAndServesManifest(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	dataDir := t.TempDir()
	server := NewServer(Config{Version: "test", DB: database, DataDir: dataDir})

	req := httptest.NewRequest(http.MethodGet, "/updates/darwin/aarch64/0.1.4", nil)
	rec := httptest.NewRecorder()
	server.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("missing manifest returned %d, want %d: %s", rec.Code, http.StatusNoContent, rec.Body.String())
	}

	for _, path := range []string{
		"/updates/darwin%2Fbad/aarch64/0.1.4",
		"/updates/darwin/aar%0Ach64/0.1.4",
		"/updates/darwin/aarch64/0.1.4%3Ftoken=secret",
	} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		rec := httptest.NewRecorder()
		server.Router().ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("%s returned %d, want %d: %s", path, rec.Code, http.StatusBadRequest, rec.Body.String())
		}
	}

	updatesDir := filepath.Join(dataDir, "updates")
	if err := os.MkdirAll(updatesDir, 0750); err != nil {
		t.Fatalf("mkdir updates: %v", err)
	}
	if err := os.WriteFile(filepath.Join(updatesDir, "latest.json"), []byte(`{"version":"0.1.5","platforms":{}}`), 0600); err != nil {
		t.Fatalf("write manifest: %v", err)
	}
	req = httptest.NewRequest(http.MethodGet, "/updates/darwin/aarch64/0.1.4+build.1", nil)
	rec = httptest.NewRecorder()
	server.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("manifest returned %d, want %d: %s", rec.Code, http.StatusOK, rec.Body.String())
	}
	if got := rec.Header().Get("X-Blackhorn-Update-Target"); got != "darwin" {
		t.Fatalf("target header = %q, want darwin", got)
	}
	if got := rec.Header().Get("X-Blackhorn-Current-Version"); got != "0.1.4+build.1" {
		t.Fatalf("version header = %q, want 0.1.4+build.1", got)
	}
}

func TestUpdateDownloadRouteValidatesAndServesAllowedFiles(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	dataDir := t.TempDir()
	server := NewServer(Config{Version: "test", DB: database, DataDir: dataDir})

	for _, path := range []string{
		"/updates/download/..%2Fsecret.dmg",
		"/updates/download/BLACKHORN%20app.tar.gz",
		"/updates/download/BLACKHORN.app.zip",
		"/updates/download/.env",
	} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		rec := httptest.NewRecorder()
		server.Router().ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("%s returned %d, want %d: %s", path, rec.Code, http.StatusBadRequest, rec.Body.String())
		}
	}

	req := httptest.NewRequest(http.MethodGet, "/updates/download/BLACKHORN.app.tar.gz", nil)
	rec := httptest.NewRecorder()
	server.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("missing allowed file returned %d, want %d: %s", rec.Code, http.StatusNotFound, rec.Body.String())
	}

	updatesDir := filepath.Join(dataDir, "updates")
	if err := os.MkdirAll(updatesDir, 0750); err != nil {
		t.Fatalf("mkdir updates: %v", err)
	}
	if err := os.WriteFile(filepath.Join(updatesDir, "BLACKHORN.app.tar.gz"), []byte("archive"), 0600); err != nil {
		t.Fatalf("write archive: %v", err)
	}
	req = httptest.NewRequest(http.MethodGet, "/updates/download/BLACKHORN.app.tar.gz", nil)
	rec = httptest.NewRecorder()
	server.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("download returned %d, want %d: %s", rec.Code, http.StatusOK, rec.Body.String())
	}
	if !strings.Contains(rec.Header().Get("Content-Disposition"), `filename="BLACKHORN.app.tar.gz"`) {
		t.Fatalf("content disposition missing safe filename: %q", rec.Header().Get("Content-Disposition"))
	}
	if rec.Body.String() != "archive" {
		t.Fatalf("download body = %q, want archive", rec.Body.String())
	}
}

func TestCreateProjectNormalizesAndValidatesInput(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})

	body := bytes.NewBufferString(`{"name":" Blackhorn ","client":"  ","description":" Security lab "}`)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/projects", body)
	rec := httptest.NewRecorder()

	server.Router().ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("create project returned %d, want %d: %s", rec.Code, http.StatusCreated, rec.Body.String())
	}
	var project db.Project
	if err := json.NewDecoder(rec.Body).Decode(&project); err != nil {
		t.Fatalf("decode project: %v", err)
	}
	if project.Name != "Blackhorn" {
		t.Fatalf("project name = %q, want Blackhorn", project.Name)
	}
	if project.Client != nil {
		t.Fatalf("blank client should be normalized away, got %q", *project.Client)
	}
	if project.Description == nil || *project.Description != "Security lab" {
		t.Fatalf("description = %v, want Security lab", project.Description)
	}

	for _, body := range []string{
		`{"name":""}`,
		`{"name":"   "}`,
		fmt.Sprintf(`{"name":"%s"}`, strings.Repeat("x", maxProjectNameLen+1)),
		fmt.Sprintf(`{"name":"valid","client":"%s"}`, strings.Repeat("x", maxProjectClientLen+1)),
		fmt.Sprintf(`{"name":"valid","description":"%s"}`, strings.Repeat("x", maxProjectDescriptionLen+1)),
	} {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/projects", bytes.NewBufferString(body))
		rec := httptest.NewRecorder()

		server.Router().ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Fatalf("invalid project body returned %d, want %d: %s", rec.Code, http.StatusBadRequest, rec.Body.String())
		}
	}
}

func TestDeleteProjectRejectsInvalidProjectID(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})

	for _, path := range []string{
		"/api/v1/projects/%20%20%20",
		"/api/v1/projects/" + strings.Repeat("p", maxProjectIDLen+1),
	} {
		req := httptest.NewRequest(http.MethodDelete, path, http.NoBody)
		rec := httptest.NewRecorder()

		server.Router().ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Fatalf("%s returned %d, want %d: %s", path, rec.Code, http.StatusBadRequest, rec.Body.String())
		}
	}
}

func TestFindingMutationInputNormalizers(t *testing.T) {
	status, reason, err := normalizeFindingStatusRequest(" accepted_risk ", stringPtr(" reason "))
	if err != nil {
		t.Fatalf("normalize status request: %v", err)
	}
	if status != "accepted_risk" || reason != "reason" {
		t.Fatalf("status/reason = %q/%q, want accepted_risk/reason", status, reason)
	}

	status, reason, err = normalizeFindingStatusRequest("open", stringPtr("   "))
	if err != nil {
		t.Fatalf("normalize blank reason: %v", err)
	}
	if status != "open" || reason != "" {
		t.Fatalf("blank reason normalized to %q/%q, want open/empty", status, reason)
	}

	tags, err := normalizeFindingTags([]string{" dns ", "", "dns", "exposure"})
	if err != nil {
		t.Fatalf("normalize tags: %v", err)
	}
	if got, want := strings.Join(tags, ","), "dns,exposure"; got != want {
		t.Fatalf("tags = %q, want %q", got, want)
	}

	for _, tc := range []struct {
		name string
		err  error
	}{
		{"blank finding id", mustErrString(normalizeFindingID("   "))},
		{"long finding id", mustErrString(normalizeFindingID(strings.Repeat("f", maxFindingIDLen+1)))},
		{"invalid status", mustErrStatus(normalizeFindingStatusRequest("archived", nil))},
		{"long reason", mustErrStatus(normalizeFindingStatusRequest("open", stringPtr(strings.Repeat("r", maxFindingStatusReasonLen+1))))},
		{"long notes", mustErrString(normalizeFindingNotes(strings.Repeat("n", maxFindingNotesLen+1)))},
		{"too many tags", mustErrTags(normalizeFindingTags(make([]string, maxFindingTags+1)))},
		{"long tag", mustErrTags(normalizeFindingTags([]string{strings.Repeat("t", maxFindingTagLen+1)}))},
		{"control tag", mustErrTags(normalizeFindingTags([]string{"bad\nline"}))},
	} {
		if tc.err == nil {
			t.Fatalf("%s: expected error", tc.name)
		}
	}
}

func TestFindingMutationHandlersRejectInvalidInput(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})

	for _, tc := range []struct {
		method string
		path   string
		body   string
	}{
		{http.MethodPost, "/api/v1/findings/finding-1/status", `{"status":"archived"}`},
		{http.MethodPost, "/api/v1/findings/finding-1/status", fmt.Sprintf(`{"status":"open","reason":"%s"}`, strings.Repeat("r", maxFindingStatusReasonLen+1))},
		{http.MethodPost, "/api/v1/findings/finding-1/notes", fmt.Sprintf(`{"notes":"%s"}`, strings.Repeat("n", maxFindingNotesLen+1))},
		{http.MethodPost, "/api/v1/findings/finding-1/tags", fmt.Sprintf(`{"tags":["%s"]}`, strings.Repeat("t", maxFindingTagLen+1))},
		{http.MethodPost, "/api/v1/findings/%20%20%20/notes", `{"notes":""}`},
	} {
		req := httptest.NewRequest(tc.method, tc.path, bytes.NewBufferString(tc.body))
		rec := httptest.NewRecorder()

		server.Router().ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Fatalf("%s %s returned %d, want %d: %s", tc.method, tc.path, rec.Code, http.StatusBadRequest, rec.Body.String())
		}
	}
}

func stringPtr(value string) *string {
	return &value
}

func mustErrString(_ string, err error) error {
	return err
}

func mustErrStatus(_ string, _ string, err error) error {
	return err
}

func mustErrTags(_ []string, err error) error {
	return err
}

func TestOptionalJSONBodyRejectsTrailingPayload(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	project, err := database.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := database.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	plan := planner.Build("scan-1", "domain", "example.com", "standard", modules.NewRegistry())
	scan, err := database.CreateScan(ctx, target.ID, "standard", plan.ToJSON())
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}

	req := httptest.NewRequest(http.MethodPost, "/api/v1/scans/"+scan.ID+"/module-policy/preview", bytes.NewBufferString(`{} {}`))
	rec := httptest.NewRecorder()

	NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()}).Router().ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("trailing JSON returned %d, want %d: %s", rec.Code, http.StatusBadRequest, rec.Body.String())
	}
}

func TestDownloadToolsRejectsInvalidToolIDs(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	body := bytes.NewBufferString(`{"tool_ids":["whois","unknown-tool"]}`)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/tools/download", body)
	rec := httptest.NewRecorder()

	NewServer(Config{
		Version:     "test",
		DB:          database,
		DataDir:     t.TempDir(),
		ToolManager: tools.NewManager(t.TempDir()),
	}).Router().ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("download invalid tool returned %d, want %d: %s", rec.Code, http.StatusBadRequest, rec.Body.String())
	}
}

func TestUpdateToolRejectsInvalidToolID(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	req := httptest.NewRequest(http.MethodPost, "/api/v1/tools/update/unknown-tool", nil)
	rec := httptest.NewRecorder()

	NewServer(Config{
		Version:     "test",
		DB:          database,
		DataDir:     t.TempDir(),
		ToolManager: tools.NewManager(t.TempDir()),
	}).Router().ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("update invalid tool returned %d, want %d: %s", rec.Code, http.StatusBadRequest, rec.Body.String())
	}
}

func TestToolMutationsRejectUnavailableToolManager(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	tests := []struct {
		name string
		path string
		body string
	}{
		{name: "download", path: "/api/v1/tools/download", body: `{"tool_ids":["whois"]}`},
		{name: "update all", path: "/api/v1/tools/update"},
		{name: "update one", path: "/api/v1/tools/update/whois"},
		{name: "repair", path: "/api/v1/tools/repair"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, tc.path, bytes.NewBufferString(tc.body))
			rec := httptest.NewRecorder()
			server.Router().ServeHTTP(rec, req)
			if rec.Code != http.StatusServiceUnavailable {
				t.Fatalf("%s returned %d, want %d: %s", tc.path, rec.Code, http.StatusServiceUnavailable, rec.Body.String())
			}
		})
	}
}

func TestPreviewScanModulePolicy(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	project, err := database.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := database.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	reg := modules.NewRegistry()
	plan := planner.Build("scan-1", "domain", "example.com", "standard", reg)
	scan, err := database.CreateScan(ctx, target.ID, "standard", plan.ToJSON())
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	body := bytes.NewBufferString(`{"disabled_modules":["web.httpx","web.paramspider","web.waybackurls","scan.naabu"]}`)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/scans/"+scan.ID+"/module-policy/preview", body)
	rec := httptest.NewRecorder()

	server.Router().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("preview returned %d: %s", rec.Code, rec.Body.String())
	}
	var got planner.ModulePolicyPreview
	if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
		t.Fatalf("decode preview: %v", err)
	}
	if _, blocked := got.BlockFor("web.whatweb"); !blocked {
		t.Fatalf("web.whatweb should be dependency-blocked: %+v", got)
	}
}

func TestPreviewScanModulePolicyUsesStageOverride(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	project, err := database.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := database.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	reg := modules.NewRegistry()
	plan := planner.Build("scan-1", "domain", "example.com", "standard", reg)
	scan, err := database.CreateScan(ctx, target.ID, "standard", plan.ToJSON())
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}

	stages := forceModuleFirst(plan.Stages, "web.whatweb")
	bodyBytes, _ := json.Marshal(map[string]any{"module_stages": stages})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/scans/"+scan.ID+"/module-policy/preview", bytes.NewReader(bodyBytes))
	rec := httptest.NewRecorder()

	NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()}).Router().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("preview returned %d: %s", rec.Code, rec.Body.String())
	}
	var got planner.ModulePolicyPreview
	if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
		t.Fatalf("decode preview: %v", err)
	}
	if _, blocked := got.BlockFor("web.whatweb"); !blocked {
		t.Fatalf("custom stage order should dependency-block web.whatweb: %+v", got)
	}
}

func TestAnalyzeTargetUsesVersionedPlanCache(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	handler := server.Router()
	body := []byte(`{"raw_input":"example.com","profile":"standard"}`)

	req := httptest.NewRequest(http.MethodPost, "/api/v1/scans/analyze", bytes.NewReader(body))
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("first analyze returned %d: %s", rec.Code, rec.Body.String())
	}
	var first planner.Plan
	if err := json.NewDecoder(rec.Body).Decode(&first); err != nil {
		t.Fatalf("decode first plan: %v", err)
	}
	if first.Trace.CacheHit {
		t.Fatal("first analyze should be a cache miss")
	}

	req = httptest.NewRequest(http.MethodPost, "/api/v1/scans/analyze", bytes.NewReader(body))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("second analyze returned %d: %s", rec.Code, rec.Body.String())
	}
	var second planner.Plan
	if err := json.NewDecoder(rec.Body).Decode(&second); err != nil {
		t.Fatalf("decode second plan: %v", err)
	}
	if !second.Trace.CacheHit {
		t.Fatalf("second analyze should be a cache hit: %+v", second.Trace)
	}
	if first.ScanID == second.ScanID {
		t.Fatalf("cache hit reused scan id %q", first.ScanID)
	}
	if first.Trace.PlanHash == "" || first.Trace.PlanHash != second.Trace.PlanHash {
		t.Fatalf("plan hash mismatch: first=%q second=%q", first.Trace.PlanHash, second.Trace.PlanHash)
	}
	if first.Trace.CacheKey == "" || first.Trace.CacheKey != second.Trace.CacheKey {
		t.Fatalf("cache key mismatch: first=%q second=%q", first.Trace.CacheKey, second.Trace.CacheKey)
	}

	req = httptest.NewRequest(http.MethodGet, "/health", nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("health returned %d: %s", rec.Code, rec.Body.String())
	}
	var health struct {
		PlannerCache planner.CacheSnapshot `json:"planner_cache"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&health); err != nil {
		t.Fatalf("decode health: %v", err)
	}
	if health.PlannerCache.Hits != 1 || health.PlannerCache.Misses != 1 {
		t.Fatalf("planner cache stats = %+v", health.PlannerCache)
	}
}

func TestModuleSettingsEndpointRedactsAndPreservesSecrets(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	const rawToken = "wpscan-real-token"
	if err := database.SetModuleSettings(ctx, "web.wpscan",
		map[string]any{"plugins_detection": "passive"},
		map[string]string{"api_token": rawToken},
	); err != nil {
		t.Fatalf("seed module settings: %v", err)
	}

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	handler := server.Router()

	req := httptest.NewRequest(http.MethodGet, "/api/v1/modules/settings", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("get module settings returned %d: %s", rec.Code, rec.Body.String())
	}
	var got map[string]db.ModuleSettings
	if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
		t.Fatalf("decode settings: %v", err)
	}
	secret := got["web.wpscan"].Secrets["api_token"]
	if secret != "configured" {
		t.Fatalf("redacted api_token = %q, want configured", secret)
	}
	if secret == rawToken {
		t.Fatal("module settings endpoint exposed the raw api_token")
	}

	body, err := json.Marshal(map[string]any{
		"module_id": "web.wpscan",
		"options": map[string]any{
			"plugins_detection": "aggressive",
		},
		"secrets": map[string]string{
			"api_token": "configured",
		},
	})
	if err != nil {
		t.Fatalf("marshal update body: %v", err)
	}
	req = httptest.NewRequest(http.MethodPost, "/api/v1/modules/settings", bytes.NewReader(body))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusNoContent {
		t.Fatalf("set module settings returned %d: %s", rec.Code, rec.Body.String())
	}
	stored, err := database.GetAllModuleSettings(ctx)
	if err != nil {
		t.Fatalf("get stored settings: %v", err)
	}
	if got := stored["web.wpscan"].Secrets["api_token"]; got != rawToken {
		t.Fatalf("stored api_token = %q, want existing raw token preserved", got)
	}
	if got := stored["web.wpscan"].Options["plugins_detection"]; got != "aggressive" {
		t.Fatalf("stored plugins_detection = %#v, want aggressive", got)
	}

	body, err = json.Marshal(map[string]any{
		"module_id":     "web.wpscan",
		"options":       map[string]any{"plugins_detection": "passive"},
		"clear_secrets": []string{" api_token "},
	})
	if err != nil {
		t.Fatalf("marshal clear body: %v", err)
	}
	req = httptest.NewRequest(http.MethodPost, "/api/v1/modules/settings", bytes.NewReader(body))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("clear module secret returned %d: %s", rec.Code, rec.Body.String())
	}
	stored, err = database.GetAllModuleSettings(ctx)
	if err != nil {
		t.Fatalf("get stored settings after clear: %v", err)
	}
	if got := stored["web.wpscan"].Secrets["api_token"]; got != "" {
		t.Fatalf("cleared api_token = %q, want empty", got)
	}
}

func TestModuleSettingsEndpointRejectsInvalidInput(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	tests := []struct {
		name string
		body map[string]any
	}{
		{
			name: "unsupported option",
			body: map[string]any{
				"module_id": "web.httpx",
				"options":   map[string]any{"unknown": true},
			},
		},
		{
			name: "fractional integer option",
			body: map[string]any{
				"module_id": "web.httpx",
				"options":   map[string]any{"threads": 1.5},
			},
		},
		{
			name: "oversized string option",
			body: map[string]any{
				"module_id": "web.nuclei",
				"options":   map[string]any{"tags": strings.Repeat("x", maxModuleSettingsStringValueLen+1)},
			},
		},
		{
			name: "unsupported secret",
			body: map[string]any{
				"module_id": "web.wpscan",
				"secrets":   map[string]any{"unknown": "secret"},
			},
		},
		{
			name: "oversized secret",
			body: map[string]any{
				"module_id": "web.wpscan",
				"secrets":   map[string]any{"api_token": strings.Repeat("s", maxModuleSettingsStringValueLen+1)},
			},
		},
		{
			name: "unsupported clear secret",
			body: map[string]any{
				"module_id":     "web.wpscan",
				"clear_secrets": []string{"unknown"},
			},
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			body, err := json.Marshal(tc.body)
			if err != nil {
				t.Fatalf("marshal body: %v", err)
			}
			req := httptest.NewRequest(http.MethodPost, "/api/v1/modules/settings", bytes.NewReader(body))
			rec := httptest.NewRecorder()
			server.Router().ServeHTTP(rec, req)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("module settings returned %d, want %d: %s", rec.Code, http.StatusBadRequest, rec.Body.String())
			}
		})
	}
}

func TestModuleTimeoutEndpointsValidateInput(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	tests := []struct {
		name string
		path string
		body map[string]any
	}{
		{
			name: "single unknown module",
			path: "/api/v1/modules/timeouts",
			body: map[string]any{"module_id": "unknown.module", "timeout_sec": 60},
		},
		{
			name: "single negative timeout",
			path: "/api/v1/modules/timeouts",
			body: map[string]any{"module_id": "web.httpx", "timeout_sec": -1},
		},
		{
			name: "single excessive timeout",
			path: "/api/v1/modules/timeouts",
			body: map[string]any{"module_id": "web.httpx", "timeout_sec": 7201},
		},
		{
			name: "batch unknown module",
			path: "/api/v1/modules/timeouts/batch",
			body: map[string]any{"timeouts": map[string]int{"unknown.module": 60}},
		},
		{
			name: "batch excessive timeout",
			path: "/api/v1/modules/timeouts/batch",
			body: map[string]any{"timeouts": map[string]int{"web.httpx": 7201}},
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			payload, err := json.Marshal(tc.body)
			if err != nil {
				t.Fatalf("marshal body: %v", err)
			}
			req := httptest.NewRequest(http.MethodPost, tc.path, bytes.NewReader(payload))
			rec := httptest.NewRecorder()
			server.Router().ServeHTTP(rec, req)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("%s returned %d, want %d: %s", tc.path, rec.Code, http.StatusBadRequest, rec.Body.String())
			}
		})
	}
}

func TestModuleTimeoutEndpointsAcceptRegisteredModules(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/modules/timeouts", bytes.NewBufferString(`{"module_id":" web.httpx ","timeout_sec":60}`))
	rec := httptest.NewRecorder()
	server.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("single timeout returned %d, want %d: %s", rec.Code, http.StatusNoContent, rec.Body.String())
	}
	if got := database.GetModuleTimeout(t.Context(), "web.httpx"); got != 60 {
		t.Fatalf("single timeout stored %d, want 60", got)
	}

	req = httptest.NewRequest(http.MethodPost, "/api/v1/modules/timeouts/batch", bytes.NewBufferString(`{"timeouts":{"web.katana":120,"web.httpx":0}}`))
	rec = httptest.NewRecorder()
	server.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("batch timeout returned %d, want %d: %s", rec.Code, http.StatusNoContent, rec.Body.String())
	}
	if got := database.GetModuleTimeout(t.Context(), "web.httpx"); got != 0 {
		t.Fatalf("zero timeout stored %d, want default", got)
	}
	if got := database.GetModuleTimeout(t.Context(), "web.katana"); got != 120 {
		t.Fatalf("batch timeout stored %d, want 120", got)
	}
}

func TestCrashLogReadsBoundedTail(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	dataDir := t.TempDir()
	var log strings.Builder
	for i := 0; i < 8_000; i++ {
		log.WriteString("crash-line-")
		log.WriteString(strings.Repeat("x", 48))
		log.WriteString("-")
		log.WriteString(time.Unix(int64(i), 0).UTC().Format(time.RFC3339))
		log.WriteString("\n")
	}
	logPath := filepath.Join(dataDir, "crash.log")
	if err := os.WriteFile(logPath, []byte(log.String()), 0o600); err != nil {
		t.Fatalf("write crash log: %v", err)
	}
	totalSize := len(log.String())

	req := httptest.NewRequest(http.MethodGet, "/crash-log", nil)
	rec := httptest.NewRecorder()
	NewServer(Config{Version: "test", DB: database, DataDir: dataDir}).Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("crash log returned %d: %s", rec.Code, rec.Body.String())
	}

	var got struct {
		Entries   []string `json:"entries"`
		SizeBytes int      `json:"size_bytes"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
		t.Fatalf("decode crash log: %v", err)
	}
	if got.SizeBytes != totalSize {
		t.Fatalf("size_bytes = %d, want %d", got.SizeBytes, totalSize)
	}
	if len(got.Entries) > 200 {
		t.Fatalf("entries length = %d, want <= 200", len(got.Entries))
	}
	joined := strings.Join(got.Entries, "\n")
	if !strings.Contains(joined, time.Unix(7_999, 0).UTC().Format(time.RFC3339)) {
		t.Fatal("bounded crash log response does not include the newest line")
	}
	if strings.Contains(joined, time.Unix(0, 0).UTC().Format(time.RFC3339)) {
		t.Fatal("bounded crash log response included the oldest line from a large log")
	}
}

func TestCrashLogRedactsSensitiveValues(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	dataDir := t.TempDir()
	raw := "panic token=plain-secret Authorization: Bearer abc.def.ghi github_pat_1234567890abcdef"
	if err := os.WriteFile(filepath.Join(dataDir, "crash.log"), []byte(raw), 0o600); err != nil {
		t.Fatalf("write crash log: %v", err)
	}

	req := httptest.NewRequest(http.MethodGet, "/crash-log", nil)
	rec := httptest.NewRecorder()
	NewServer(Config{Version: "test", DB: database, DataDir: dataDir}).Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("crash log returned %d: %s", rec.Code, rec.Body.String())
	}

	body := rec.Body.String()
	for _, leaked := range []string{"plain-secret", "abc.def.ghi", "1234567890abcdef"} {
		if strings.Contains(body, leaked) {
			t.Fatalf("crash log leaked %q in %s", leaked, body)
		}
	}
	if !strings.Contains(body, "[redacted]") {
		t.Fatalf("crash log did not include redaction marker: %s", body)
	}
}

func TestListScansPaginates(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	project, err := database.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := database.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	base := time.Date(2026, 6, 3, 12, 0, 0, 0, time.UTC)
	for i := 0; i < 5; i++ {
		scan, err := database.CreateScan(ctx, target.ID, "standard", `{}`)
		if err != nil {
			t.Fatalf("create scan %d: %v", i, err)
		}
		if _, err := database.ExecContext(ctx,
			`UPDATE scans SET created_at = ? WHERE id = ?`,
			base.Add(time.Duration(i)*time.Minute).Format(time.RFC3339),
			scan.ID,
		); err != nil {
			t.Fatalf("set scan created_at %d: %v", i, err)
		}
	}

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	handler := server.Router()

	firstReq := httptest.NewRequest(http.MethodGet, "/api/v1/scans?limit=2&offset=0", nil)
	firstRec := httptest.NewRecorder()
	handler.ServeHTTP(firstRec, firstReq)
	if firstRec.Code != http.StatusOK {
		t.Fatalf("first page returned %d: %s", firstRec.Code, firstRec.Body.String())
	}
	var first []db.Scan
	if err := json.NewDecoder(firstRec.Body).Decode(&first); err != nil {
		t.Fatalf("decode first page: %v", err)
	}
	if len(first) != 2 {
		t.Fatalf("first page length = %d, want 2", len(first))
	}

	secondReq := httptest.NewRequest(http.MethodGet, "/api/v1/scans?limit=2&offset=2", nil)
	secondRec := httptest.NewRecorder()
	handler.ServeHTTP(secondRec, secondReq)
	if secondRec.Code != http.StatusOK {
		t.Fatalf("second page returned %d: %s", secondRec.Code, secondRec.Body.String())
	}
	var second []db.Scan
	if err := json.NewDecoder(secondRec.Body).Decode(&second); err != nil {
		t.Fatalf("decode second page: %v", err)
	}
	if len(second) != 2 {
		t.Fatalf("second page length = %d, want 2", len(second))
	}
	seen := map[string]bool{}
	for _, scan := range first {
		seen[scan.ID] = true
	}
	for _, scan := range second {
		if seen[scan.ID] {
			t.Fatalf("scan %s appeared in both pages", scan.ID)
		}
	}
}

func TestScanJobsEndpointPaginates(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	project, err := database.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := database.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	scan, err := database.CreateScan(ctx, target.ID, "standard", `{}`)
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}

	base := time.Date(2026, 6, 5, 12, 0, 0, 0, time.UTC)
	for i := 0; i < 4; i++ {
		job, err := database.CreateScanJob(ctx, scan.ID, fmt.Sprintf("module.%d", i), fmt.Sprintf("Module %d", i))
		if err != nil {
			t.Fatalf("create job %d: %v", i, err)
		}
		if _, err := database.ExecContext(ctx,
			`UPDATE scan_jobs SET started_at = ? WHERE id = ?`,
			base.Add(time.Duration(i)*time.Minute).Format(time.RFC3339),
			job.ID,
		); err != nil {
			t.Fatalf("set job started_at %d: %v", i, err)
		}
	}

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	req := httptest.NewRequest(http.MethodGet, "/api/v1/scans/"+scan.ID+"/jobs?limit=2&offset=1", nil)
	rec := httptest.NewRecorder()
	server.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("scan jobs returned %d: %s", rec.Code, rec.Body.String())
	}

	var jobs []db.ScanJob
	if err := json.NewDecoder(rec.Body).Decode(&jobs); err != nil {
		t.Fatalf("decode jobs: %v", err)
	}
	if len(jobs) != 2 {
		t.Fatalf("jobs length = %d, want 2", len(jobs))
	}
	if jobs[0].ModuleID != "module.1" || jobs[1].ModuleID != "module.2" {
		t.Fatalf("jobs page = [%s %s], want [module.1 module.2]", jobs[0].ModuleID, jobs[1].ModuleID)
	}
}

func TestScanAuditEndpointPaginates(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	base := time.Date(2026, 6, 5, 13, 0, 0, 0, time.UTC)
	for i := 0; i < 5; i++ {
		if _, err := database.ExecContext(ctx,
			`INSERT INTO audit_log (id, action, entity_type, entity_id, details, timestamp)
			 VALUES (?, ?, ?, ?, ?, ?)`,
			fmt.Sprintf("audit-%d", i),
			fmt.Sprintf("scan.event.%d", i),
			"scan",
			"scan-1",
			"{}",
			base.Add(time.Duration(i)*time.Minute).Format(time.RFC3339),
		); err != nil {
			t.Fatalf("insert audit log %d: %v", i, err)
		}
	}

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	req := httptest.NewRequest(http.MethodGet, "/api/v1/scans/scan-1/audit?limit=2&offset=2", nil)
	rec := httptest.NewRecorder()
	server.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("scan audit returned %d: %s", rec.Code, rec.Body.String())
	}

	var events []map[string]any
	if err := json.NewDecoder(rec.Body).Decode(&events); err != nil {
		t.Fatalf("decode audit events: %v", err)
	}
	if len(events) != 2 {
		t.Fatalf("audit events length = %d, want 2", len(events))
	}
	if events[0]["action"] != "scan.event.2" || events[1]["action"] != "scan.event.3" {
		t.Fatalf("audit page actions = [%v %v], want [scan.event.2 scan.event.3]", events[0]["action"], events[1]["action"])
	}
}

func TestReportHistoryPaginates(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	project, err := database.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := database.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	scan, err := database.CreateScan(ctx, target.ID, "standard", `{}`)
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}

	base := time.Date(2026, 6, 3, 13, 0, 0, 0, time.UTC)
	for i, id := range []string{"rh-0", "rh-1", "rh-2", "rh-3", "rh-4"} {
		_, err := database.ExecContext(ctx,
			`INSERT INTO report_history (id, scan_id, format, report_type, file_path, size_bytes, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?)`,
			id, scan.ID, "html", "technical", "/tmp/"+id+".html", int64(i+1),
			base.Add(time.Duration(i)*time.Minute).Format(time.RFC3339),
		)
		if err != nil {
			t.Fatalf("insert report history %d: %v", i, err)
		}
	}

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	req := httptest.NewRequest(http.MethodGet, "/api/v1/scans/"+scan.ID+"/reports?limit=2&offset=1", nil)
	rec := httptest.NewRecorder()
	server.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("report history returned %d: %s", rec.Code, rec.Body.String())
	}
	var got []db.ReportHistory
	if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
		t.Fatalf("decode report history: %v", err)
	}
	if len(got) != 2 {
		t.Fatalf("report history length = %d, want 2", len(got))
	}
	if got[0].ID != "rh-3" || got[1].ID != "rh-2" {
		t.Fatalf("report history page IDs = %v, want [rh-3 rh-2]", []string{got[0].ID, got[1].ID})
	}
}

func TestReportRequestNormalizers(t *testing.T) {
	scanID, format, reportType, brand, err := normalizeReportRequest(
		" scan/id ",
		" Markdown ",
		" Executive ",
		" BLACKHORN ",
		" Analyst ",
		" footer ",
		" #AABBCC ",
	)
	if err != nil {
		t.Fatalf("normalize valid report request: %v", err)
	}
	if scanID != "scan/id" {
		t.Fatalf("scanID = %q, want scan/id", scanID)
	}
	if format != "markdown" {
		t.Fatalf("format = %q, want markdown", format)
	}
	if reportType != "executive" {
		t.Fatalf("reportType = %q, want executive", reportType)
	}
	if brand.CompanyName != "BLACKHORN" || brand.AnalystName != "Analyst" || brand.ReportFooter != "footer" {
		t.Fatalf("brand text was not trimmed: %#v", brand)
	}
	if brand.PrimaryColor != "#aabbcc" {
		t.Fatalf("primary color = %q, want #aabbcc", brand.PrimaryColor)
	}

	for name, args := range map[string][7]string{
		"blank scan id":       {"   ", "html", "technical", "", "", "", ""},
		"control scan id":     {"scan\nid", "html", "technical", "", "", "", ""},
		"invalid format":      {"scan-1", "zip", "technical", "", "", "", ""},
		"invalid report type": {"scan-1", "html", "../technical", "", "", "", ""},
		"control company":     {"scan-1", "html", "technical", "BLACK\nHORN", "", "", ""},
		"long company":        {"scan-1", "html", "technical", strings.Repeat("x", maxReportBrandNameLen+1), "", "", ""},
		"short color":         {"scan-1", "html", "technical", "", "", "", "#abc"},
		"missing hash color":  {"scan-1", "html", "technical", "", "", "", "00c8cc"},
		"invalid hex color":   {"scan-1", "html", "technical", "", "", "", "#gggggg"},
	} {
		t.Run(name, func(t *testing.T) {
			_, _, _, _, err := normalizeReportRequest(args[0], args[1], args[2], args[3], args[4], args[5], args[6])
			if err == nil {
				t.Fatal("normalizeReportRequest succeeded, want error")
			}
		})
	}
}

func TestGenerateReportRejectsInvalidInput(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	for name, tc := range map[string]struct {
		path string
		body string
	}{
		"invalid format":      {path: "/api/v1/scans/scan-1/report", body: `{"format":"zip"}`},
		"invalid report type": {path: "/api/v1/scans/scan-1/report", body: `{"format":"html","report_type":"../technical"}`},
		"invalid color":       {path: "/api/v1/scans/scan-1/report", body: `{"format":"html","primary_color":"#abc"}`},
		"blank scan id":       {path: "/api/v1/scans/%20%20%20/report", body: `{"format":"html"}`},
	} {
		t.Run(name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, tc.path, bytes.NewBufferString(tc.body))
			rec := httptest.NewRecorder()

			server.Router().ServeHTTP(rec, req)

			if rec.Code != http.StatusBadRequest {
				t.Fatalf("generate report returned %d, want %d: %s", rec.Code, http.StatusBadRequest, rec.Body.String())
			}
		})
	}
}

func TestReportHistoryRejectsInvalidScanID(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	req := httptest.NewRequest(http.MethodGet, "/api/v1/scans/%20%20%20/reports", nil)
	rec := httptest.NewRecorder()

	server.Router().ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("report history returned %d, want %d: %s", rec.Code, http.StatusBadRequest, rec.Body.String())
	}
}

func TestNormalizeScanIDRejectsInvalidInput(t *testing.T) {
	id, err := normalizeScanID(" scan/id ")
	if err != nil {
		t.Fatalf("normalize valid scan id: %v", err)
	}
	if id != "scan/id" {
		t.Fatalf("scan id = %q, want scan/id", id)
	}

	for _, raw := range []string{"", "   ", strings.Repeat("x", maxScanIDLen+1), "scan\nid"} {
		if _, err := normalizeScanID(raw); err == nil {
			t.Fatalf("normalizeScanID(%q) succeeded, want error", raw)
		}
	}
}

func TestScanRouteIDsRejectInvalidInput(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	for name, tc := range map[string]struct {
		method string
		path   string
		body   string
	}{
		"get scan":          {method: http.MethodGet, path: "/api/v1/scans/%20%20%20"},
		"scan jobs":         {method: http.MethodGet, path: "/api/v1/scans/%20%20%20/jobs"},
		"scan metrics":      {method: http.MethodGet, path: "/api/v1/scans/%20%20%20/metrics"},
		"start scan":        {method: http.MethodPost, path: "/api/v1/scans/%20%20%20/start", body: `{}`},
		"preview policy":    {method: http.MethodPost, path: "/api/v1/scans/%20%20%20/module-policy/preview", body: `{}`},
		"cancel scan":       {method: http.MethodPost, path: "/api/v1/scans/%20%20%20/cancel"},
		"approve scan":      {method: http.MethodPost, path: "/api/v1/scans/%20%20%20/approve", body: `{}`},
		"pause scan":        {method: http.MethodPost, path: "/api/v1/scans/%20%20%20/pause"},
		"resume scan":       {method: http.MethodPost, path: "/api/v1/scans/%20%20%20/resume"},
		"retry module":      {method: http.MethodPost, path: "/api/v1/scans/%20%20%20/retry-module", body: `{"module_id":"recon.dig"}`},
		"compare primary":   {method: http.MethodGet, path: "/api/v1/scans/%20%20%20/compare/scan-2"},
		"compare secondary": {method: http.MethodGet, path: "/api/v1/scans/scan-1/compare/%20%20%20"},
		"assets":            {method: http.MethodGet, path: "/api/v1/scans/%20%20%20/assets"},
		"asset relations":   {method: http.MethodGet, path: "/api/v1/scans/%20%20%20/asset-relations"},
		"findings":          {method: http.MethodGet, path: "/api/v1/scans/%20%20%20/findings"},
		"assets csv":        {method: http.MethodGet, path: "/api/v1/scans/%20%20%20/assets/csv"},
		"audit log":         {method: http.MethodGet, path: "/api/v1/scans/%20%20%20/audit"},
		"overlong scan id":  {method: http.MethodGet, path: "/api/v1/scans/" + strings.Repeat("x", maxScanIDLen+1)},
		"control scan id":   {method: http.MethodGet, path: "/api/v1/scans/scan%0Aid"},
	} {
		t.Run(name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, bytes.NewBufferString(tc.body))
			rec := httptest.NewRecorder()

			server.Router().ServeHTTP(rec, req)

			if rec.Code != http.StatusBadRequest {
				t.Fatalf("%s %s returned %d, want %d: %s", tc.method, tc.path, rec.Code, http.StatusBadRequest, rec.Body.String())
			}
		})
	}
}

func TestFindingRouteIDsRejectInvalidInput(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	for name, tc := range map[string]struct {
		method string
		path   string
		body   string
	}{
		"evidence":      {method: http.MethodGet, path: "/api/v1/findings/%20%20%20/evidence"},
		"export zip":    {method: http.MethodPost, path: "/api/v1/findings/%20%20%20/export"},
		"export github": {method: http.MethodPost, path: "/api/v1/findings/%20%20%20/export/github", body: `{"repo_url":"https://github.com/example/repo"}`},
		"export jira":   {method: http.MethodPost, path: "/api/v1/findings/%20%20%20/export/jira", body: `{"jira_url":"https://jira.example","project_key":"SEC"}`},
		"overlong id":   {method: http.MethodGet, path: "/api/v1/findings/" + strings.Repeat("x", maxFindingIDLen+1) + "/evidence"},
		"control id":    {method: http.MethodGet, path: "/api/v1/findings/finding%0Aid/evidence"},
	} {
		t.Run(name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, bytes.NewBufferString(tc.body))
			rec := httptest.NewRecorder()

			server.Router().ServeHTTP(rec, req)

			if rec.Code != http.StatusBadRequest {
				t.Fatalf("%s %s returned %d, want %d: %s", tc.method, tc.path, rec.Code, http.StatusBadRequest, rec.Body.String())
			}
		})
	}
}

func TestFindingExportNormalizers(t *testing.T) {
	baseURL, err := normalizeHTTPSBaseURL(" https://github.example.com/org/repo/ ", "repo_url")
	if err != nil {
		t.Fatalf("normalize valid base URL: %v", err)
	}
	if baseURL != "https://github.example.com/org/repo" {
		t.Fatalf("base URL = %q, want https://github.example.com/org/repo", baseURL)
	}

	projectKey, err := normalizeJiraProjectKey(" sec_1 ")
	if err != nil {
		t.Fatalf("normalize valid project key: %v", err)
	}
	if projectKey != "SEC_1" {
		t.Fatalf("project key = %q, want SEC_1", projectKey)
	}

	credentialURL := "https" + "://user:" + "pass@github.example.com/org/repo"
	for name, tc := range map[string]struct {
		raw   string
		field string
	}{
		"blank":        {raw: "   ", field: "repo_url"},
		"too long":     {raw: "https://" + strings.Repeat("x", maxExportBaseURLLen) + ".example", field: "repo_url"},
		"http":         {raw: "http://github.example.com/org/repo", field: "repo_url"},
		"missing host": {raw: "https:///org/repo", field: "repo_url"},
		"credentials":  {raw: credentialURL, field: "repo_url"},
		"query":        {raw: "https://github.example.com/org/repo?token=secret", field: "repo_url"},
		"fragment":     {raw: "https://github.example.com/org/repo#secret", field: "repo_url"},
	} {
		t.Run("url "+name, func(t *testing.T) {
			if _, err := normalizeHTTPSBaseURL(tc.raw, tc.field); err == nil {
				t.Fatal("normalizeHTTPSBaseURL succeeded, want error")
			}
		})
	}

	for _, raw := range []string{"", "  ", "1SEC", "SEC-1", strings.Repeat("S", maxJiraProjectKeyLen+1)} {
		if _, err := normalizeJiraProjectKey(raw); err == nil {
			t.Fatalf("normalizeJiraProjectKey(%q) succeeded, want error", raw)
		}
	}
}

func TestFindingExportRejectsInvalidExternalFields(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	credentialedRepoURL := fmt.Sprintf("%s://%s:%s@%s", "https", "user", "pass", "github.example.com/org/repo")
	credentialBody := fmt.Sprintf(`{"repo_url":%q}`, credentialedRepoURL)
	for name, tc := range map[string]struct {
		path string
		body string
	}{
		"github http":        {path: "/api/v1/findings/finding-1/export/github", body: `{"repo_url":"http://github.example.com/org/repo"}`},
		"github credentials": {path: "/api/v1/findings/finding-1/export/github", body: credentialBody},
		"github query":       {path: "/api/v1/findings/finding-1/export/github", body: `{"repo_url":"https://github.example.com/org/repo?token=secret"}`},
		"jira http":          {path: "/api/v1/findings/finding-1/export/jira", body: `{"jira_url":"http://jira.example","project_key":"SEC"}`},
		"jira bad key":       {path: "/api/v1/findings/finding-1/export/jira", body: `{"jira_url":"https://jira.example","project_key":"1SEC"}`},
	} {
		t.Run(name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, tc.path, bytes.NewBufferString(tc.body))
			rec := httptest.NewRecorder()

			server.Router().ServeHTTP(rec, req)

			if rec.Code != http.StatusBadRequest {
				t.Fatalf("export returned %d, want %d: %s", rec.Code, http.StatusBadRequest, rec.Body.String())
			}
		})
	}
}

func TestFindingExportNormalizesExternalFields(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	project, err := database.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := database.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	scan, err := database.CreateScan(ctx, target.ID, "standard", `{}`)
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}
	seedFinding(t, database, scan.ID, nil, "export finding", 8)
	findingID := strings.ReplaceAll(scan.ID+"-export finding", " ", "-")

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	req := httptest.NewRequest(
		http.MethodPost,
		"/api/v1/findings/"+findingID+"/export/github",
		bytes.NewBufferString(`{"repo_url":" https://github.example.com/org/repo/ "}`),
	)
	rec := httptest.NewRecorder()
	server.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("github export returned %d: %s", rec.Code, rec.Body.String())
	}
	var githubResp map[string]string
	if err := json.NewDecoder(rec.Body).Decode(&githubResp); err != nil {
		t.Fatalf("decode github response: %v", err)
	}
	if !strings.HasPrefix(githubResp["url"], "https://github.example.com/org/repo/issues/new?") {
		t.Fatalf("github URL was not normalized: %s", githubResp["url"])
	}

	req = httptest.NewRequest(
		http.MethodPost,
		"/api/v1/findings/"+findingID+"/export/jira",
		bytes.NewBufferString(`{"jira_url":" https://jira.example/ ","project_key":" sec_1 "}`),
	)
	rec = httptest.NewRecorder()
	server.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("jira export returned %d: %s", rec.Code, rec.Body.String())
	}
	var jiraResp map[string]string
	if err := json.NewDecoder(rec.Body).Decode(&jiraResp); err != nil {
		t.Fatalf("decode jira response: %v", err)
	}
	if !strings.HasPrefix(jiraResp["url"], "https://jira.example/secure/CreateIssueDetails!init.jspa?") {
		t.Fatalf("jira URL was not normalized: %s", jiraResp["url"])
	}
	if !strings.Contains(jiraResp["url"], "pid=SEC_1") {
		t.Fatalf("jira URL did not normalize project key: %s", jiraResp["url"])
	}
}

func TestAssetCollectionDefaultsToBoundedPage(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	project, err := database.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := database.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	scan, err := database.CreateScan(ctx, target.ID, "standard", `{}`)
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}
	for i := 0; i < defaultCollectionLimit+1; i++ {
		value := fmt.Sprintf("host-%04d.example.com", i)
		if _, err := database.UpsertAsset(ctx, scan.ID, "subdomain", value, value, nil, true); err != nil {
			t.Fatalf("insert asset %d: %v", i, err)
		}
	}

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	req := httptest.NewRequest(http.MethodGet, "/api/v1/scans/"+scan.ID+"/assets", nil)
	rec := httptest.NewRecorder()
	server.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("assets returned %d: %s", rec.Code, rec.Body.String())
	}
	var got []db.Asset
	if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
		t.Fatalf("decode assets: %v", err)
	}
	if len(got) != defaultCollectionLimit {
		t.Fatalf("assets length = %d, want default bounded page %d", len(got), defaultCollectionLimit)
	}
}

func TestCompareScansReturnsBoundedDiffSamples(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	project, err := database.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := database.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	scanA, err := database.CreateScan(ctx, target.ID, "standard", `{}`)
	if err != nil {
		t.Fatalf("create scan A: %v", err)
	}
	scanB, err := database.CreateScan(ctx, target.ID, "standard", `{}`)
	if err != nil {
		t.Fatalf("create scan B: %v", err)
	}

	sharedA := seedAsset(t, database, scanA.ID, "https://shared.example", "shared-a")
	sharedB := seedAsset(t, database, scanB.ID, "https://shared.example", "shared-b")
	seedFinding(t, database, scanA.ID, &sharedA.ID, "shared finding", 5)
	seedFinding(t, database, scanB.ID, &sharedB.ID, "shared finding", 5)

	for i, suffix := range []string{"a", "b", "c"} {
		removed := seedAsset(t, database, scanA.ID, "https://removed"+suffix+".example", "removed-"+suffix)
		added := seedAsset(t, database, scanB.ID, "https://new"+suffix+".example", "new-"+suffix)
		seedFinding(t, database, scanA.ID, &removed.ID, "fixed finding "+suffix, float64(90-i))
		seedFinding(t, database, scanB.ID, &added.ID, "new finding "+suffix, float64(90-i))
	}

	req := httptest.NewRequest(http.MethodGet, "/api/v1/scans/"+scanA.ID+"/compare/"+scanB.ID+"?limit=2", nil)
	rec := httptest.NewRecorder()
	NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()}).Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("compare returned %d: %s", rec.Code, rec.Body.String())
	}

	var got struct {
		FindingsNew    []db.Finding `json:"findings_new"`
		FindingsFixed  []db.Finding `json:"findings_fixed"`
		AssetsNew      []db.Asset   `json:"assets_new"`
		AssetsRemoved  []db.Asset   `json:"assets_removed"`
		FindingsACount int          `json:"findings_a_count"`
		FindingsBCount int          `json:"findings_b_count"`
		AssetsACount   int          `json:"assets_a_count"`
		AssetsBCount   int          `json:"assets_b_count"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
		t.Fatalf("decode compare: %v", err)
	}
	if len(got.FindingsNew) != 2 || len(got.FindingsFixed) != 2 || len(got.AssetsNew) != 2 || len(got.AssetsRemoved) != 2 {
		t.Fatalf("diff samples were not bounded to limit=2: %+v", got)
	}
	if got.FindingsACount != 4 || got.FindingsBCount != 4 || got.AssetsACount != 4 || got.AssetsBCount != 4 {
		t.Fatalf("total counts not preserved: %+v", got)
	}
	for _, finding := range got.FindingsNew {
		if !strings.HasPrefix(finding.Title, "new finding") {
			t.Fatalf("unexpected new finding sample: %+v", finding)
		}
	}
}

func TestGetFindingEvidenceDoesNotExposeLocalPathOrRawPreview(t *testing.T) {
	ctx := t.Context()
	dataDir := t.TempDir()
	database, err := db.Open(dataDir)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	project, err := database.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := database.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	scan, err := database.CreateScan(ctx, target.ID, "standard", `{}`)
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}
	finding := &db.Finding{
		ID:          "finding-evidence-response",
		ScanID:      scan.ID,
		Type:        "vulnerability",
		Title:       "Evidence response finding",
		Description: "Evidence response test",
		Severity:    "high",
		RiskScore:   7,
		Confidence:  "high",
		CveIDs:      "[]",
		CweIDs:      "[]",
		Status:      "open",
		References:  "[]",
		Tags:        "[]",
		ModuleID:    "test.module",
	}
	if err := database.InsertFinding(ctx, finding); err != nil {
		t.Fatalf("insert finding: %v", err)
	}

	bearer := "abc.def.ghi"
	githubLike := "github_pat_" + "abcdefghijklmnopqrstuvwxyz"
	preview := "Authorization: Bearer " + bearer + " https://user:" + "pass@example.test/?api_" + "key=value " + githubLike
	localPath := filepath.Join(dataDir, "scans", scan.ID, "evidence", finding.ID, "response.txt")
	if _, err := database.InsertEvidence(ctx, finding.ID, "response", localPath, strings.Repeat("a", 64), int64(len(preview)), preview, 3.2); err != nil {
		t.Fatalf("insert evidence: %v", err)
	}

	req := httptest.NewRequest(http.MethodGet, "/api/v1/findings/"+finding.ID+"/evidence", nil)
	rec := httptest.NewRecorder()
	NewServer(Config{Version: "test", DB: database, DataDir: dataDir}).Router().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body=%s", rec.Code, rec.Body.String())
	}
	body := rec.Body.String()
	for _, leaked := range []string{"file_path", localPath, dataDir, bearer, githubLike, "api_key=value", "pass@"} {
		if strings.Contains(body, leaked) {
			t.Fatalf("evidence response leaked %q in %s", leaked, body)
		}
	}
	if !strings.Contains(body, "[redacted]") {
		t.Fatalf("evidence response = %s, want redaction marker", body)
	}
	var got []map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if len(got) != 1 {
		t.Fatalf("evidence response count = %d, want 1: %+v", len(got), got)
	}
	if _, ok := got[0]["file_path"]; ok {
		t.Fatalf("evidence response must not include file_path: %+v", got[0])
	}
	if got[0]["hash_sha256"] == "" {
		t.Fatalf("evidence response missing hash: %+v", got[0])
	}
}

func seedAsset(t *testing.T, database *db.DB, scanID, value, fingerprint string) *db.Asset {
	t.Helper()
	asset, err := database.UpsertAsset(t.Context(), scanID, "url", value, fingerprint, map[string]any{}, true)
	if err != nil {
		t.Fatalf("seed asset %s: %v", value, err)
	}
	return asset
}

func seedFinding(t *testing.T, database *db.DB, scanID string, assetID *string, title string, risk float64) {
	t.Helper()
	if err := database.InsertFinding(t.Context(), &db.Finding{
		ID:          strings.ReplaceAll(scanID+"-"+title, " ", "-"),
		ScanID:      scanID,
		AssetID:     assetID,
		Type:        "vulnerability",
		Title:       title,
		Description: title,
		Severity:    "high",
		RiskScore:   risk,
		Confidence:  "high",
		CveIDs:      "[]",
		CweIDs:      "[]",
		Status:      "open",
		References:  "[]",
		Tags:        "[]",
		ModuleID:    "test.module",
	}); err != nil {
		t.Fatalf("seed finding %s: %v", title, err)
	}
}

func TestPauseResumePersistsScanStatus(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	project, err := database.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := database.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	scan, err := database.CreateScan(ctx, target.ID, "standard", `{}`)
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}
	if err := database.UpdateScanStatus(ctx, scan.ID, "running"); err != nil {
		t.Fatalf("mark running: %v", err)
	}

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	server.runningMu.Lock()
	server.running[scan.ID] = func() {}
	server.runningMu.Unlock()
	handler := server.Router()

	req := httptest.NewRequest(http.MethodPost, "/api/v1/scans/"+scan.ID+"/pause", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("pause returned %d: %s", rec.Code, rec.Body.String())
	}
	paused, err := database.GetScan(ctx, scan.ID)
	if err != nil {
		t.Fatalf("get paused scan: %v", err)
	}
	if paused.Status != "paused" {
		t.Fatalf("pause status = %q, want paused", paused.Status)
	}

	req = httptest.NewRequest(http.MethodPost, "/api/v1/scans/"+scan.ID+"/resume", nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("resume returned %d: %s", rec.Code, rec.Body.String())
	}
	resumed, err := database.GetScan(ctx, scan.ID)
	if err != nil {
		t.Fatalf("get resumed scan: %v", err)
	}
	if resumed.Status != "running" {
		t.Fatalf("resume status = %q, want running", resumed.Status)
	}
}

func TestCancelScanPersistsCancelledStatus(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	project, err := database.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := database.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	scan, err := database.CreateScan(ctx, target.ID, "standard", `{}`)
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}
	if err := database.UpdateScanStatus(ctx, scan.ID, "running"); err != nil {
		t.Fatalf("mark running: %v", err)
	}

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	server.runningMu.Lock()
	server.running[scan.ID] = func() {}
	server.runningMu.Unlock()

	req := httptest.NewRequest(http.MethodPost, "/api/v1/scans/"+scan.ID+"/cancel", nil)
	rec := httptest.NewRecorder()
	server.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("cancel returned %d: %s", rec.Code, rec.Body.String())
	}
	cancelled, err := database.GetScan(ctx, scan.ID)
	if err != nil {
		t.Fatalf("get cancelled scan: %v", err)
	}
	if cancelled.Status != "cancelled" {
		t.Fatalf("cancel status = %q, want cancelled", cancelled.Status)
	}
}

func TestScanExecutionLifecycleRejectsDuplicateAndAllowsCancel(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	ctx, cancel, ok := server.beginScanExecution("scan-1", "scan")
	if !ok {
		t.Fatal("first beginScanExecution returned duplicate")
	}
	if ctx == nil || cancel == nil {
		t.Fatal("beginScanExecution returned nil context/cancel")
	}

	duplicateCtx, duplicateCancel, ok := server.beginScanExecution("scan-1", "scan")
	if ok {
		t.Fatal("duplicate beginScanExecution succeeded")
	}
	if duplicateCtx != nil || duplicateCancel != nil {
		t.Fatal("duplicate beginScanExecution returned context/cancel")
	}

	cancel()
	select {
	case <-ctx.Done():
	case <-time.After(time.Second):
		t.Fatal("cancel did not cancel execution context")
	}

	server.endScanExecution("scan-1")
	_, cancel, ok = server.beginScanExecution("scan-1", "scan")
	if !ok {
		t.Fatal("beginScanExecution did not allow scan after end")
	}
	cancel()
	server.endScanExecution("scan-1")
}

func TestPauseRejectsRetryExecutionKind(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	project, err := database.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := database.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	scan, err := database.CreateScan(ctx, target.ID, "standard", `{}`)
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	_, cancel, ok := server.beginScanExecution(scan.ID, "retry")
	if !ok {
		t.Fatal("begin retry execution failed")
	}
	defer func() {
		cancel()
		server.endScanExecution(scan.ID)
	}()

	req := httptest.NewRequest(http.MethodPost, "/api/v1/scans/"+scan.ID+"/pause", nil)
	rec := httptest.NewRecorder()
	server.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusConflict {
		t.Fatalf("pause retry execution returned %d, want %d: %s", rec.Code, http.StatusConflict, rec.Body.String())
	}
}

func TestStartScanClearsDisabledModulesWithEmptyList(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	project, err := database.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := database.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	emptyPlan := &planner.Plan{ScanID: "scan-1", TargetType: "domain", TargetValue: "example.com", Profile: "standard"}
	scan, err := database.CreateScan(ctx, target.ID, "standard", emptyPlan.ToJSON())
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}
	if err := database.SetDisabledModules(ctx, scan.ID, []string{"web.httpx"}); err != nil {
		t.Fatalf("seed disabled modules: %v", err)
	}

	server := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/scans/"+scan.ID+"/start", bytes.NewBufferString(`{"disabled_modules":[]}`))
	rec := httptest.NewRecorder()

	server.Router().ServeHTTP(rec, req)

	if rec.Code != http.StatusAccepted {
		t.Fatalf("start returned %d: %s", rec.Code, rec.Body.String())
	}
	disabled, err := database.GetDisabledModules(ctx, scan.ID)
	if err != nil {
		t.Fatalf("get disabled modules: %v", err)
	}
	if len(disabled) != 0 {
		t.Fatalf("disabled modules were not cleared: %v", disabled)
	}
}

func TestStartScanPersistsModuleStageOverride(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	project, err := database.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := database.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	plan := &planner.Plan{
		ScanID:      "scan-1",
		TargetType:  "domain",
		TargetValue: "example.com",
		Profile:     "standard",
		Modules:     []planner.ModuleNode{{ModuleID: "a"}, {ModuleID: "b"}},
		Stages:      [][]string{{"a"}, {"b"}},
	}
	scan, err := database.CreateScan(ctx, target.ID, "standard", plan.ToJSON())
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}

	body := bytes.NewBufferString(`{"disabled_modules":[],"module_stages":[["b"],["a"]]}`)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/scans/"+scan.ID+"/start", body)
	rec := httptest.NewRecorder()

	NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()}).Router().ServeHTTP(rec, req)

	if rec.Code != http.StatusAccepted {
		t.Fatalf("start returned %d: %s", rec.Code, rec.Body.String())
	}
	updated, err := database.GetScan(ctx, scan.ID)
	if err != nil {
		t.Fatalf("get scan: %v", err)
	}
	updatedPlan, err := planner.FromJSON(updated.Plan)
	if err != nil {
		t.Fatalf("parse updated plan: %v", err)
	}
	if got := updatedPlan.Stages[0][0]; got != "b" {
		t.Fatalf("first persisted module = %q, want b", got)
	}
}

func forceModuleFirst(stages [][]string, moduleID string) [][]string {
	out := [][]string{{moduleID}}
	rest := make([]string, 0)
	for _, stage := range stages {
		for _, id := range stage {
			if id != moduleID {
				rest = append(rest, id)
			}
		}
	}
	return append(out, rest)
}
