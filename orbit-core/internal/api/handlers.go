package api

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/orbit-security/orbit-core/internal/classifier"
	"github.com/orbit-security/orbit-core/internal/db"
	"github.com/orbit-security/orbit-core/internal/evidence"
	"github.com/orbit-security/orbit-core/internal/modules"
	"github.com/orbit-security/orbit-core/internal/planner"
	"github.com/orbit-security/orbit-core/internal/privacy"
	"github.com/orbit-security/orbit-core/internal/process"
	"github.com/orbit-security/orbit-core/internal/reports"
)

const (
	maxCrashLogTailBytes   int64 = 256 * 1024
	defaultCollectionLimit       = 1000
	maxCollectionLimit           = 5000
	maxCollectionOffset          = 1_000_000
	assetCSVBatchSize            = 1000
	maxJSONBodyBytes       int64 = 1 * 1024 * 1024
)

// ─── Health ──────────────────────────────────────────────────────

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	// Verifica conectividade do banco
	dbOK := s.cfg.DB != nil
	if dbOK {
		if err := s.cfg.DB.Ping(); err != nil {
			dbOK = false
		}
	}
	status := "ok"
	if !dbOK {
		status = "degraded"
	}
	toolsDirOK := false
	if s.cfg.ToolManager != nil {
		toolsDirOK = s.cfg.ToolManager.Diagnostic(s.runner).ToolsDirOK
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status":         status,
		"version":        s.cfg.Version,
		"schema_version": "2026.06.01",
		"db_ok":          dbOK,
		"modules":        len(s.reg.All()),
		"data_dir":       s.cfg.DataDir,
		"tools_dir_ok":   toolsDirOK,
		"platform": map[string]string{
			"os":   runtime.GOOS,
			"arch": runtime.GOARCH,
		},
		"memory":        runtimeMemoryStats(),
		"planner_cache": s.plans.Snapshot(),
	})
}

func runtimeMemoryStats() map[string]uint64 {
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	return map[string]uint64{
		"alloc_bytes":      mem.Alloc,
		"sys_bytes":        mem.Sys,
		"heap_alloc_bytes": mem.HeapAlloc,
		"heap_inuse_bytes": mem.HeapInuse,
		"heap_idle_bytes":  mem.HeapIdle,
		"next_gc_bytes":    mem.NextGC,
		"num_gc":           uint64(mem.NumGC),
	}
}

func (s *Server) handleCrashLog(w http.ResponseWriter, r *http.Request) {
	logPath := filepath.Join(s.cfg.DataDir, "crash.log")
	content, sizeBytes, err := readFileTail(logPath, maxCrashLogTailBytes)
	if err != nil {
		if os.IsNotExist(err) {
			writeJSON(w, http.StatusOK, map[string]any{"entries": []string{}, "size_bytes": 0})
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	// Retorna as últimas 200 linhas para não sobrecarregar
	lines := strings.Split(string(content), "\n")
	if len(lines) > 200 {
		lines = lines[len(lines)-200:]
	}
	for i := range lines {
		lines[i] = process.SanitizePreview(lines[i])
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"entries":    lines,
		"size_bytes": sizeBytes,
	})
}

func readFileTail(path string, maxBytes int64) ([]byte, int64, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, 0, err
	}
	defer file.Close()

	info, err := file.Stat()
	if err != nil {
		return nil, 0, err
	}
	size := info.Size()
	if maxBytes <= 0 || maxBytes > size {
		maxBytes = size
	}
	if _, err := file.Seek(size-maxBytes, io.SeekStart); err != nil {
		return nil, size, err
	}
	content, err := io.ReadAll(io.LimitReader(file, maxBytes))
	if err != nil {
		return nil, size, err
	}
	return content, size, nil
}

func (s *Server) handleUpdateManifest(w http.ResponseWriter, r *http.Request) {
	target := chi.URLParam(r, "target")
	arch := chi.URLParam(r, "arch")
	currentVersion := chi.URLParam(r, "current_version")
	manifestPath := filepath.Join(s.cfg.DataDir, "updates", "latest.json")

	payload, err := os.ReadFile(manifestPath)
	if err != nil {
		if os.IsNotExist(err) {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	var manifest map[string]any
	if err := json.Unmarshal(payload, &manifest); err != nil {
		writeError(w, http.StatusInternalServerError, "invalid update manifest")
		return
	}
	if manifest["version"] == nil {
		writeError(w, http.StatusInternalServerError, "update manifest missing version")
		return
	}

	// Verifica assinatura ed25519 antes de servir o manifesto (#90)
	if s.cfg.Updater != nil {
		if err := s.cfg.Updater.VerifyManifest(payload); err != nil {
			slog.Error("update manifest signature invalid", "error", err)
			writeError(w, http.StatusForbidden, "update manifest signature invalid")
			return
		}
	}

	w.Header().Set("X-Blackhorn-Update-Target", target)
	w.Header().Set("X-Blackhorn-Update-Arch", arch)
	w.Header().Set("X-Blackhorn-Current-Version", currentVersion)
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(payload)
}

func (s *Server) handleUpdateDownload(w http.ResponseWriter, r *http.Request) {
	name := filepath.Base(chi.URLParam(r, "file"))
	if name == "." || name == "/" || name == "" {
		writeError(w, http.StatusBadRequest, "invalid update file")
		return
	}
	path := filepath.Join(s.cfg.DataDir, "updates", name)
	if _, err := os.Stat(path); err != nil {
		if os.IsNotExist(err) {
			writeError(w, http.StatusNotFound, "update file not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
	http.ServeFile(w, r, path)
}

func boundedQueryInt(r *http.Request, key string, fallback, min, max int) int {
	raw := strings.TrimSpace(r.URL.Query().Get(key))
	if raw == "" {
		return fallback
	}
	value, err := strconv.Atoi(raw)
	if err != nil {
		return fallback
	}
	if value < min {
		return min
	}
	if value > max {
		return max
	}
	return value
}

func decodeJSONBody(w http.ResponseWriter, r *http.Request, dst any) error {
	r.Body = http.MaxBytesReader(w, r.Body, maxJSONBodyBytes)
	decoder := json.NewDecoder(r.Body)
	decoder.UseNumber()
	if err := decoder.Decode(dst); err != nil {
		return err
	}
	var extra struct{}
	if err := decoder.Decode(&extra); err != io.EOF {
		return errors.New("request body must contain a single JSON value")
	}
	return nil
}

func decodeOptionalJSONBody(w http.ResponseWriter, r *http.Request, dst any) error {
	r.Body = http.MaxBytesReader(w, r.Body, maxJSONBodyBytes)
	decoder := json.NewDecoder(r.Body)
	decoder.UseNumber()
	if err := decoder.Decode(dst); err != nil {
		if errors.Is(err, io.EOF) {
			return nil
		}
		return err
	}
	var extra struct{}
	if err := decoder.Decode(&extra); err != io.EOF {
		return errors.New("request body must contain a single JSON value")
	}
	return nil
}

// ─── Projects ────────────────────────────────────────────────────

func (s *Server) handleListProjects(w http.ResponseWriter, r *http.Request) {
	projects, err := s.cfg.DB.ListProjects(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, projects)
}

func (s *Server) handleCreateProject(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name        string  `json:"name"`
		Client      *string `json:"client"`
		Description *string `json:"description"`
	}
	if err := decodeJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if body.Name == "" {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}
	p, err := s.cfg.DB.CreateProject(r.Context(), body.Name, body.Client, body.Description)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.cfg.DB.AuditLog(r.Context(), "project.created", "project", p.ID, map[string]any{"name": p.Name})
	writeJSON(w, http.StatusCreated, p)
}

func (s *Server) handleDeleteProject(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if err := s.cfg.DB.DeleteProject(r.Context(), id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ─── Scans ───────────────────────────────────────────────────────

func (s *Server) handleAnalyzeTarget(w http.ResponseWriter, r *http.Request) {
	var body struct {
		RawInput          string  `json:"raw_input"`
		ProjectID         string  `json:"project_id"`
		Profile           string  `json:"profile"`
		AuthorizationNote *string `json:"authorization_note"`
	}
	if err := decodeJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if body.RawInput == "" {
		writeError(w, http.StatusBadRequest, "raw_input is required")
		return
	}

	// Classifica o target
	profile := classifier.Classify(body.RawInput)
	if profile == nil {
		writeError(w, http.StatusBadRequest, "invalid or unsupported target format")
		return
	}

	// Garante que o projeto existe; se project_id vazio, usa/cria default
	projectID := body.ProjectID
	if projectID == "" {
		p, err := s.cfg.DB.EnsureDefaultProject(r.Context())
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		projectID = p.ID
	}

	// Cria ou reutiliza target
	target, err := s.cfg.DB.CreateTarget(r.Context(),
		projectID, body.RawInput, string(profile.Type),
		profile.NormalizedValue, body.AuthorizationNote)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	// Constrói o plano
	scanProfile := body.Profile
	if scanProfile == "" {
		scanProfile = "standard"
	}

	// Cria scan entry
	scan, err := s.cfg.DB.CreateScan(r.Context(), target.ID, scanProfile, "{}")
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	plan, planCacheHit := s.plans.Get(scan.ID, string(profile.Type), profile.NormalizedValue, scanProfile)
	if !planCacheHit {
		plan = planner.Build(scan.ID, string(profile.Type), profile.NormalizedValue, scanProfile, s.reg)
		s.plans.Store(plan)
	}
	planCacheStats := s.plans.Snapshot()

	// Salva o plano no scan
	s.cfg.DB.SetScanPlan(r.Context(), scan.ID, plan.ToJSON())

	s.cfg.DB.AuditLog(r.Context(), "scan.analyzed", "scan", scan.ID, map[string]any{
		"target_hash":     privacy.Fingerprint("target", body.RawInput),
		"target_type":     string(profile.Type),
		"profile":         scanProfile,
		"planner_version": plan.Trace.PlannerVersion,
		"policy_version":  plan.Trace.PolicyVersion,
		"plan_hash":       plan.Trace.PlanHash,
		"confidence":      plan.Trace.Confidence,
		"cache_key":       plan.Trace.CacheKey,
		"cache_hit":       planCacheHit,
		"cache_hit_rate":  planCacheStats.HitRate,
	})

	writeJSON(w, http.StatusOK, plan)
}

func (s *Server) handleStartScan(w http.ResponseWriter, r *http.Request) {
	scanID := chi.URLParam(r, "id")
	var body struct {
		DisabledModules []string   `json:"disabled_modules"`
		RateLimitPerSec int        `json:"rate_limit_per_sec"`
		ModuleStages    [][]string `json:"module_stages"`
	}
	if err := decodeOptionalJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	scan, err := s.cfg.DB.GetScan(r.Context(), scanID)
	if err != nil {
		writeError(w, http.StatusNotFound, "scan not found")
		return
	}
	if body.ModuleStages != nil {
		if err := s.applyModuleStageOverride(r.Context(), scan, body.ModuleStages); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	}
	// Persiste no scan para o executor poder filtrar. Lista vazia limpa escolhas antigas.
	if err := s.cfg.DB.SetDisabledModules(r.Context(), scanID, body.DisabledModules); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if body.RateLimitPerSec > 0 {
		if err := s.cfg.DB.SetScanRateLimit(r.Context(), scanID, body.RateLimitPerSec); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
	}
	s.startScanByID(w, r, scanID, http.StatusConflict)
}

func (s *Server) handlePreviewScanModulePolicy(w http.ResponseWriter, r *http.Request) {
	scanID := chi.URLParam(r, "id")
	var body struct {
		DisabledModules []string   `json:"disabled_modules"`
		ModuleStages    [][]string `json:"module_stages"`
	}
	if err := decodeOptionalJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	scan, err := s.cfg.DB.GetScan(r.Context(), scanID)
	if err != nil {
		writeError(w, http.StatusNotFound, "scan not found")
		return
	}
	plan, err := planner.FromJSON(scan.Plan)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if body.ModuleStages != nil {
		if err := planner.ApplyStageOrder(plan, body.ModuleStages); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	}
	writeJSON(w, http.StatusOK, planner.ResolveModulePolicy(plan, s.reg, body.DisabledModules))
}

func (s *Server) handleCancelScan(w http.ResponseWriter, r *http.Request) {
	scanID := chi.URLParam(r, "id")
	scan, err := s.cfg.DB.GetScan(r.Context(), scanID)
	if err != nil {
		writeError(w, http.StatusNotFound, "scan not found")
		return
	}

	s.runningMu.Lock()
	cancel, ok := s.running[scanID]
	s.runningMu.Unlock()

	if ok {
		cancel()
	}
	if scan.Status != "completed" && scan.Status != "failed" && scan.Status != "cancelled" {
		if err := s.cfg.DB.UpdateScanStatus(r.Context(), scanID, "cancelled"); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		s.cfg.DB.AuditLog(r.Context(), "scan.cancelled", "scan", scanID, nil)
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleApproveScan(w http.ResponseWriter, r *http.Request) {
	scanID := chi.URLParam(r, "id")
	var body struct {
		DisabledModules []string   `json:"disabled_modules"`
		RateLimitPerSec int        `json:"rate_limit_per_sec"`
		ModuleStages    [][]string `json:"module_stages"`
	}
	if err := decodeOptionalJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	scan, err := s.cfg.DB.GetScan(r.Context(), scanID)
	if err != nil {
		writeError(w, http.StatusNotFound, "scan not found")
		return
	}
	if body.ModuleStages != nil {
		if err := s.applyModuleStageOverride(r.Context(), scan, body.ModuleStages); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	}
	if err := s.cfg.DB.SetDisabledModules(r.Context(), scanID, body.DisabledModules); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if body.RateLimitPerSec > 0 {
		if err := s.cfg.DB.SetScanRateLimit(r.Context(), scanID, body.RateLimitPerSec); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
	}
	s.handleStartScanByID(w, r, scanID)
}

func (s *Server) applyModuleStageOverride(ctx context.Context, scan *db.Scan, moduleStages [][]string) error {
	plan, err := planner.FromJSON(scan.Plan)
	if err != nil {
		return err
	}
	if err := planner.ApplyStageOrder(plan, moduleStages); err != nil {
		return err
	}
	return s.cfg.DB.SetScanPlan(ctx, scan.ID, plan.ToJSON())
}

func (s *Server) handlePauseScan(w http.ResponseWriter, r *http.Request) {
	scanID := chi.URLParam(r, "id")
	s.runningMu.Lock()
	_, running := s.running[scanID]
	s.runningMu.Unlock()
	if !running {
		writeError(w, http.StatusConflict, "scan is not running")
		return
	}
	if !s.exec.PauseScan(scanID) {
		writeError(w, http.StatusConflict, "scan already paused")
		return
	}
	if err := s.cfg.DB.UpdateScanStatus(r.Context(), scanID, "paused"); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.cfg.DB.AuditLog(r.Context(), "scan.paused", "scan", scanID, nil)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleResumeScan(w http.ResponseWriter, r *http.Request) {
	scanID := chi.URLParam(r, "id")
	if !s.exec.ResumeScan(scanID) {
		writeError(w, http.StatusConflict, "scan is not paused")
		return
	}
	if err := s.cfg.DB.UpdateScanStatus(r.Context(), scanID, "running"); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.cfg.DB.AuditLog(r.Context(), "scan.resumed", "scan", scanID, nil)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleStartScanByID(w http.ResponseWriter, r *http.Request, scanID string) {
	s.startScanByID(w, r, scanID, http.StatusAccepted)
}

func (s *Server) startScanByID(w http.ResponseWriter, r *http.Request, scanID string, alreadyRunningStatus int) {
	if scanID == "" {
		writeError(w, http.StatusBadRequest, "scan id is required")
		return
	}
	if _, err := s.cfg.DB.GetScan(r.Context(), scanID); err != nil {
		writeError(w, http.StatusNotFound, "scan not found")
		return
	}

	s.runningMu.Lock()
	if _, exists := s.running[scanID]; exists {
		s.runningMu.Unlock()
		if alreadyRunningStatus >= http.StatusBadRequest {
			writeError(w, alreadyRunningStatus, "scan already running")
		} else {
			w.WriteHeader(alreadyRunningStatus)
		}
		return
	}

	ctx, cancel := context.WithCancel(context.Background())
	s.running[scanID] = cancel
	s.runningMu.Unlock()

	go func() {
		defer func() {
			s.runningMu.Lock()
			delete(s.running, scanID)
			s.runningMu.Unlock()
		}()
		if err := s.exec.Run(ctx, scanID); err != nil {
			_ = s.cfg.DB.UpdateScanStatus(context.Background(), scanID, "failed")
			s.cfg.DB.AuditLog(context.Background(), "scan.failed", "scan", scanID, map[string]any{
				"error": err.Error(),
			})
			s.emitter.Emit("scan:failed", map[string]any{
				"scan_id": scanID,
				"error":   err.Error(),
			})
		}
	}()

	w.WriteHeader(http.StatusAccepted)
}

func (s *Server) handleExportAssetsCSV(w http.ResponseWriter, r *http.Request) {
	scanID := chi.URLParam(r, "id")
	firstPage, err := s.cfg.DB.GetAssetsPage(r.Context(), scanID, assetCSVBatchSize, 0)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	nameID := scanID
	if len(nameID) > 8 {
		nameID = nameID[:8]
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="assets-`+nameID+`.csv"`)

	writer := csv.NewWriter(w)
	if err := writer.Write([]string{"type", "value", "criticality", "in_scope", "first_seen", "last_seen"}); err != nil {
		return
	}
	writeAssetCSVPage := func(assets []db.Asset) error {
		for _, a := range assets {
			if err := writer.Write([]string{
				a.Type,
				a.Value,
				fmt.Sprintf("%.2f", a.Criticality),
				strconv.FormatBool(a.InScope),
				a.FirstSeen.Format(time.RFC3339),
				a.LastSeen.Format(time.RFC3339),
			}); err != nil {
				return err
			}
		}
		writer.Flush()
		return writer.Error()
	}
	if err := writeAssetCSVPage(firstPage); err != nil {
		slog.Warn("failed to stream first assets CSV page", "scan_id", scanID, "error", err)
		return
	}
	for offset := assetCSVBatchSize; len(firstPage) == assetCSVBatchSize; offset += assetCSVBatchSize {
		assets, err := s.cfg.DB.GetAssetsPage(r.Context(), scanID, assetCSVBatchSize, offset)
		if err != nil {
			slog.Warn("failed to stream assets CSV page", "scan_id", scanID, "offset", offset, "error", err)
			return
		}
		if len(assets) == 0 {
			return
		}
		if err := writeAssetCSVPage(assets); err != nil {
			slog.Warn("failed to stream assets CSV page", "scan_id", scanID, "offset", offset, "error", err)
			return
		}
		if len(assets) < assetCSVBatchSize {
			return
		}
	}
}

func (s *Server) handleGetScanMetrics(w http.ResponseWriter, r *http.Request) {
	scanID := chi.URLParam(r, "id")
	snap, ok := s.exec.GetMetrics(scanID)
	if !ok {
		// Scan não está ativo — retorna vazio em vez de 404
		writeJSON(w, http.StatusOK, map[string]any{"scan_id": scanID, "active": false})
		return
	}
	writeJSON(w, http.StatusOK, snap)
}

func (s *Server) handleGetScan(w http.ResponseWriter, r *http.Request) {
	scan, err := s.cfg.DB.GetScan(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusNotFound, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, scan)
}

func (s *Server) handleGetScanJobs(w http.ResponseWriter, r *http.Request) {
	jobs, err := s.cfg.DB.GetScanJobs(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, jobs)
}

func (s *Server) handleListScans(w http.ResponseWriter, r *http.Request) {
	pid := r.URL.Query().Get("project_id")
	var pidPtr *string
	if pid != "" {
		pidPtr = &pid
	}
	scans, err := s.cfg.DB.ListScansPage(
		r.Context(),
		pidPtr,
		boundedQueryInt(r, "limit", 100, 1, 500),
		boundedQueryInt(r, "offset", 0, 0, 1_000_000),
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, scans)
}

// ─── Assets ──────────────────────────────────────────────────────

func (s *Server) handleCompareScans(w http.ResponseWriter, r *http.Request) {
	scanID := chi.URLParam(r, "id")
	otherID := chi.URLParam(r, "other_id")
	ctx := r.Context()
	limit := boundedQueryInt(r, "limit", 200, 1, 1000)

	findingsACount, err := s.cfg.DB.CountFindings(ctx, scanID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	findingsBCount, err := s.cfg.DB.CountFindings(ctx, otherID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	assetsACount, err := s.cfg.DB.CountAssets(ctx, scanID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	assetsBCount, err := s.cfg.DB.CountAssets(ctx, otherID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	newFindings, err := s.cfg.DB.FindingsAbsentFromScan(ctx, otherID, scanID, limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	fixedFindings, err := s.cfg.DB.FindingsAbsentFromScan(ctx, scanID, otherID, limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	newAssets, err := s.cfg.DB.AssetsAbsentFromScan(ctx, otherID, scanID, limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	removedAssets, err := s.cfg.DB.AssetsAbsentFromScan(ctx, scanID, otherID, limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"scan_a":           scanID,
		"scan_b":           otherID,
		"findings_new":     newFindings,
		"findings_fixed":   fixedFindings,
		"assets_new":       newAssets,
		"assets_removed":   removedAssets,
		"findings_a_count": findingsACount,
		"findings_b_count": findingsBCount,
		"assets_a_count":   assetsACount,
		"assets_b_count":   assetsBCount,
	})
}

func (s *Server) handleGetAssets(w http.ResponseWriter, r *http.Request) {
	assets, err := s.cfg.DB.GetAssetsPage(
		r.Context(),
		chi.URLParam(r, "id"),
		boundedQueryInt(r, "limit", defaultCollectionLimit, 1, maxCollectionLimit),
		boundedQueryInt(r, "offset", 0, 0, maxCollectionOffset),
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, assets)
}

func (s *Server) handleGetAssetRelations(w http.ResponseWriter, r *http.Request) {
	rels, err := s.cfg.DB.GetAssetRelationsPage(
		r.Context(),
		chi.URLParam(r, "id"),
		boundedQueryInt(r, "limit", defaultCollectionLimit, 1, maxCollectionLimit),
		boundedQueryInt(r, "offset", 0, 0, maxCollectionOffset),
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, rels)
}

// ─── Findings ────────────────────────────────────────────────────

func (s *Server) handleGetFindings(w http.ResponseWriter, r *http.Request) {
	findings, err := s.cfg.DB.GetFindingsPage(
		r.Context(),
		chi.URLParam(r, "id"),
		boundedQueryInt(r, "limit", defaultCollectionLimit, 1, maxCollectionLimit),
		boundedQueryInt(r, "offset", 0, 0, maxCollectionOffset),
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, findings)
}

func (s *Server) handleUpdateFindingStatus(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Status string `json:"status"`
		Reason string `json:"reason"`
	}
	if err := decodeJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	id := chi.URLParam(r, "id")
	if err := s.cfg.DB.UpdateFindingStatusWithReason(r.Context(), id, body.Status, body.Reason); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.cfg.DB.AuditLog(r.Context(), "finding.status_changed", "finding", id, map[string]any{
		"status": body.Status,
		"reason": body.Reason,
	})
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleUpdateFindingNotes(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Notes string `json:"notes"`
	}
	if err := decodeJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	id := chi.URLParam(r, "id")
	if err := s.cfg.DB.UpdateFindingNotes(r.Context(), id, body.Notes); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleUpdateFindingTags(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Tags []string `json:"tags"`
	}
	if err := decodeJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	tagsJSON, _ := json.Marshal(body.Tags)
	id := chi.URLParam(r, "id")
	if err := s.cfg.DB.UpdateFindingCustomTags(r.Context(), id, string(tagsJSON)); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleGetEvidence(w http.ResponseWriter, r *http.Request) {
	evs, err := s.cfg.DB.GetFindingEvidence(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, evs)
}

func (s *Server) handleExportEvidence(w http.ResponseWriter, r *http.Request) {
	path, err := evidence.ExportFindingZIP(r.Context(), s.cfg.DB, s.cfg.DataDir, chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"path": path})
}

// handleExportFindingGitHub gera uma URL pré-preenchida de new issue no GitHub para um finding.
func (s *Server) handleExportFindingGitHub(w http.ResponseWriter, r *http.Request) {
	var body struct {
		RepoURL string `json:"repo_url"`
	}
	if err := decodeJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	findings, err := s.cfg.DB.GetFindingByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "finding not found")
		return
	}
	title := fmt.Sprintf("[SECURITY] %s — %s", strings.ToUpper(findings.Severity), findings.Title)
	body2 := fmt.Sprintf("## Security Finding\n\n**Severity:** %s\n**Risk Score:** %.1f\n**Asset:** %s\n**Module:** %s\n\n### Description\n%s\n\n### Remediation\n%s\n\n---\n*Generated by BLACKHORN Security*",
		findings.Severity, findings.RiskScore, findings.AssetValue, findings.ModuleID, findings.Description,
		func() string {
			if findings.Remediation != nil {
				return *findings.Remediation
			}
			return "See security team for guidance."
		}(),
	)
	issueURL := body.RepoURL + "/issues/new?title=" + urlEncode(title) + "&body=" + urlEncode(body2) + "&labels=security,bug"
	writeJSON(w, http.StatusOK, map[string]string{"url": issueURL})
}

// handleExportFindingJira gera uma URL pré-preenchida de create issue no Jira para um finding.
func (s *Server) handleExportFindingJira(w http.ResponseWriter, r *http.Request) {
	var body struct {
		JiraURL    string `json:"jira_url"`
		ProjectKey string `json:"project_key"`
	}
	if err := decodeJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	findings, err := s.cfg.DB.GetFindingByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "finding not found")
		return
	}
	summary := fmt.Sprintf("[SECURITY] %s — %s", strings.ToUpper(findings.Severity), findings.Title)
	issueURL := fmt.Sprintf("%s/secure/CreateIssueDetails!init.jspa?pid=%s&issuetype=1&summary=%s&priority=%s",
		body.JiraURL, body.ProjectKey,
		urlEncode(summary),
		jiraPriority(findings.Severity),
	)
	writeJSON(w, http.StatusOK, map[string]string{"url": issueURL})
}

func urlEncode(s string) string {
	var out strings.Builder
	for _, r := range s {
		switch {
		case r >= 'A' && r <= 'Z', r >= 'a' && r <= 'z', r >= '0' && r <= '9',
			r == '-', r == '_', r == '.', r == '~':
			out.WriteRune(r)
		case r == ' ':
			out.WriteString("+")
		default:
			out.WriteString(fmt.Sprintf("%%%02X", r))
		}
	}
	return out.String()
}

func jiraPriority(severity string) string {
	switch strings.ToLower(severity) {
	case "critical":
		return "1" // Highest
	case "high":
		return "2" // High
	case "medium":
		return "3" // Medium
	default:
		return "4" // Low
	}
}

// ─── Scan Retry ──────────────────────────────────────────────────

func (s *Server) handleRetryModule(w http.ResponseWriter, r *http.Request) {
	scanID := chi.URLParam(r, "id")
	var body struct {
		ModuleID string `json:"module_id"`
	}
	if err := decodeJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if body.ModuleID == "" {
		writeError(w, http.StatusBadRequest, "module_id is required")
		return
	}

	s.runningMu.Lock()
	_, alreadyRunning := s.running[scanID]
	s.runningMu.Unlock()
	if alreadyRunning {
		writeError(w, http.StatusConflict, "scan is already running; wait for it to complete before retrying a module")
		return
	}

	scan, err := s.cfg.DB.GetScan(r.Context(), scanID)
	if err != nil {
		writeError(w, http.StatusNotFound, "scan not found")
		return
	}

	go func() {
		if err := s.exec.RetryModule(context.Background(), scan, body.ModuleID); err != nil {
			s.emitter.Emit("scan:module_retry_failed", map[string]any{
				"scan_id":   scanID,
				"module_id": body.ModuleID,
				"error":     err.Error(),
			})
		}
	}()
	w.WriteHeader(http.StatusAccepted)
}

// ─── Relatórios ──────────────────────────────────────────────────

func (s *Server) handleGenerateReport(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Format       string `json:"format"`
		ReportType   string `json:"report_type"`
		CompanyName  string `json:"company_name"`
		AnalystName  string `json:"analyst_name"`
		FooterText   string `json:"footer_text"`
		PrimaryColor string `json:"primary_color"`
	}
	if err := decodeJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if body.ReportType == "" {
		body.ReportType = "technical"
	}
	brand := reports.Branding{
		CompanyName:  body.CompanyName,
		AnalystName:  body.AnalystName,
		ReportFooter: body.FooterText,
		PrimaryColor: body.PrimaryColor,
	}
	scanID := chi.URLParam(r, "id")
	path, err := reports.GenerateWithBranding(r.Context(), s.cfg.DB, s.cfg.DataDir, scanID, body.Format, body.ReportType, brand)
	if err != nil {
		if errors.Is(err, reports.ErrUnsupportedFormat) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"path": path, "status": "generated", "report_type": body.ReportType})
}

func (s *Server) handleGetReportHistory(w http.ResponseWriter, r *http.Request) {
	history, err := s.cfg.DB.GetReportHistoryPage(
		r.Context(),
		chi.URLParam(r, "id"),
		boundedQueryInt(r, "limit", 50, 1, 200),
		boundedQueryInt(r, "offset", 0, 0, 1_000_000),
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, history)
}

func (s *Server) handleGetScanAuditLog(w http.ResponseWriter, r *http.Request) {
	events, err := s.cfg.DB.GetAuditLog(r.Context(), chi.URLParam(r, "id"), 200)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, events)
}

// ─── Tools ───────────────────────────────────────────────────────

func (s *Server) handleListTools(w http.ResponseWriter, r *http.Request) {
	if s.cfg.ToolManager == nil {
		writeJSON(w, http.StatusOK, map[string]any{"tools": []any{}, "resolved_path": ""})
		return
	}
	tools := s.cfg.ToolManager.ListToolsWithVersions(s.runner, s.cfg.DB, r.Context())
	writeJSON(w, http.StatusOK, map[string]any{
		"tools":         tools,
		"resolved_path": s.runner.ResolvedEnvPATH(),
	})
}

func (s *Server) handleDownloadTools(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ToolIDs []string `json:"tool_ids"`
	}
	if err := decodeJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	go s.cfg.ToolManager.DownloadTools(body.ToolIDs, s.emitter)
	w.WriteHeader(http.StatusAccepted)
}

func (s *Server) handleUpdateTools(w http.ResponseWriter, r *http.Request) {
	go s.cfg.ToolManager.UpdateAll(s.emitter)
	w.WriteHeader(http.StatusAccepted)
}

func (s *Server) handleRepairTools(w http.ResponseWriter, r *http.Request) {
	go s.cfg.ToolManager.RepairAll(s.runner, s.emitter)
	w.WriteHeader(http.StatusAccepted)
}

func (s *Server) handleUpdateTool(w http.ResponseWriter, r *http.Request) {
	toolID := chi.URLParam(r, "id")
	go s.cfg.ToolManager.DownloadTools([]string{toolID}, s.emitter)
	w.WriteHeader(http.StatusAccepted)
}

func (s *Server) handleToolDiagnostic(w http.ResponseWriter, r *http.Request) {
	if s.cfg.ToolManager == nil {
		writeJSON(w, http.StatusOK, map[string]any{"tools_dir": "", "tools_dir_ok": false, "path_dirs": []string{}, "system_tools": []any{}, "perm_issues": []string{}})
		return
	}
	result := s.cfg.ToolManager.Diagnostic(s.runner)
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleGetModuleTimeouts(w http.ResponseWriter, r *http.Request) {
	timeouts, err := s.cfg.DB.GetAllModuleTimeouts(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, timeouts)
}

func (s *Server) handleGetModuleSettingsSchema(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, modules.ModuleSettingsSchemas())
}

func (s *Server) handleGetModuleSettings(w http.ResponseWriter, r *http.Request) {
	settings, err := s.cfg.DB.GetAllModuleSettings(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	redacted := make(map[string]db.ModuleSettings, len(settings))
	for moduleID, value := range settings {
		copySettings := db.ModuleSettings{
			Options: value.Options,
			Secrets: map[string]string{},
		}
		for key, secret := range value.Secrets {
			if strings.TrimSpace(secret) != "" {
				copySettings.Secrets[key] = "configured"
			}
		}
		redacted[moduleID] = copySettings
	}
	writeJSON(w, http.StatusOK, redacted)
}

func (s *Server) handleSetModuleSettings(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ModuleID     string            `json:"module_id"`
		Options      map[string]any    `json:"options"`
		Secrets      map[string]string `json:"secrets"`
		ClearSecrets []string          `json:"clear_secrets"`
	}
	if err := decodeJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	body.ModuleID = strings.TrimSpace(body.ModuleID)
	if body.ModuleID == "" {
		writeError(w, http.StatusBadRequest, "module_id is required")
		return
	}
	if _, ok := s.reg.Get(body.ModuleID); !ok {
		writeError(w, http.StatusBadRequest, "module_id is not registered")
		return
	}

	options, secrets, err := sanitizeModuleSettings(r.Context(), s.cfg.DB, body.ModuleID, body.Options, body.Secrets, body.ClearSecrets)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.cfg.DB.SetModuleSettings(r.Context(), body.ModuleID, options, secrets); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func sanitizeModuleSettings(ctx context.Context, database *db.DB, moduleID string, rawOptions map[string]any, rawSecrets map[string]string, clearSecrets []string) (map[string]any, map[string]string, error) {
	schema, ok := moduleSettingsSchemaByID(moduleID)
	if !ok {
		return map[string]any{}, map[string]string{}, nil
	}
	optionSchema := make(map[string]modules.ModuleOptionSchema, len(schema.Options))
	for _, opt := range schema.Options {
		optionSchema[opt.Key] = opt
	}
	secretSchema := make(map[string]modules.ModuleSecretSchema, len(schema.Secrets))
	for _, secret := range schema.Secrets {
		secretSchema[secret.Key] = secret
	}

	options := make(map[string]any, len(rawOptions))
	for key, value := range rawOptions {
		spec, ok := optionSchema[key]
		if !ok {
			return nil, nil, fmt.Errorf("unsupported option %q for %s", key, moduleID)
		}
		normalized, include, err := normalizeModuleOption(spec, value)
		if err != nil {
			return nil, nil, err
		}
		if include {
			options[key] = normalized
		}
	}

	current, err := database.GetAllModuleSettings(ctx)
	if err != nil {
		return nil, nil, err
	}
	secrets := map[string]string{}
	if existing, ok := current[moduleID]; ok {
		for key, value := range existing.Secrets {
			if _, allowed := secretSchema[key]; allowed && strings.TrimSpace(value) != "" {
				secrets[key] = value
			}
		}
	}
	for _, key := range clearSecrets {
		delete(secrets, strings.TrimSpace(key))
	}
	for key, value := range rawSecrets {
		if _, ok := secretSchema[key]; !ok {
			return nil, nil, fmt.Errorf("unsupported secret %q for %s", key, moduleID)
		}
		value = strings.TrimSpace(value)
		if value != "" && value != "configured" {
			secrets[key] = value
		}
	}
	return options, secrets, nil
}

func moduleSettingsSchemaByID(moduleID string) (modules.ModuleSettingsSchema, bool) {
	for _, schema := range modules.ModuleSettingsSchemas() {
		if schema.ModuleID == moduleID {
			return schema, true
		}
	}
	return modules.ModuleSettingsSchema{}, false
}

func normalizeModuleOption(spec modules.ModuleOptionSchema, value any) (any, bool, error) {
	if value == nil {
		return nil, false, nil
	}
	switch spec.Type {
	case "boolean":
		v, ok := value.(bool)
		if !ok {
			return nil, false, fmt.Errorf("%s must be boolean", spec.Key)
		}
		return v, true, nil
	case "integer":
		n, ok := numericInt(value)
		if !ok {
			return nil, false, fmt.Errorf("%s must be integer", spec.Key)
		}
		if spec.Min > 0 && n < spec.Min {
			n = spec.Min
		}
		if spec.Max > 0 && n > spec.Max {
			n = spec.Max
		}
		return n, true, nil
	case "string":
		v, ok := value.(string)
		if !ok {
			return nil, false, fmt.Errorf("%s must be string", spec.Key)
		}
		return strings.TrimSpace(v), strings.TrimSpace(v) != "", nil
	case "choice":
		v, ok := value.(string)
		if !ok {
			return nil, false, fmt.Errorf("%s must be string", spec.Key)
		}
		v = strings.TrimSpace(v)
		for _, choice := range spec.Choices {
			if v == choice {
				return v, true, nil
			}
		}
		return nil, false, fmt.Errorf("%s must be one of: %s", spec.Key, strings.Join(spec.Choices, ", "))
	default:
		return nil, false, fmt.Errorf("unsupported option type %q", spec.Type)
	}
}

func numericInt(value any) (int, bool) {
	switch v := value.(type) {
	case float64:
		return int(v), true
	case int:
		return v, true
	case json.Number:
		n, err := v.Int64()
		return int(n), err == nil
	default:
		return 0, false
	}
}

func (s *Server) handleSetModuleTimeout(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ModuleID   string `json:"module_id"`
		TimeoutSec int    `json:"timeout_sec"`
	}
	if err := decodeJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if body.ModuleID == "" {
		writeError(w, http.StatusBadRequest, "module_id is required")
		return
	}
	if err := s.cfg.DB.SetModuleTimeout(r.Context(), body.ModuleID, body.TimeoutSec); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleReplaceModuleTimeouts(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Timeouts map[string]int `json:"timeouts"`
	}
	if err := decodeJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	cleaned := make(map[string]int, len(body.Timeouts))
	for moduleID, timeoutSec := range body.Timeouts {
		moduleID = strings.TrimSpace(moduleID)
		if moduleID == "" {
			writeError(w, http.StatusBadRequest, "module_id is required")
			return
		}
		if timeoutSec < 0 || timeoutSec > 7200 {
			writeError(w, http.StatusBadRequest, "timeout_sec must be between 0 and 7200")
			return
		}
		if timeoutSec > 0 {
			cleaned[moduleID] = timeoutSec
		}
	}

	if err := s.cfg.DB.ReplaceModuleTimeouts(r.Context(), cleaned); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
