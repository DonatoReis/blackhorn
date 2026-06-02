package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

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
