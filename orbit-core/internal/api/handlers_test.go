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
