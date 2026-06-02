package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/orbit-security/orbit-core/internal/classifier"
	"github.com/orbit-security/orbit-core/internal/db"
	"github.com/orbit-security/orbit-core/internal/evidence"
	"github.com/orbit-security/orbit-core/internal/planner"
	"github.com/orbit-security/orbit-core/internal/reports"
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
	})
}

func (s *Server) handleCrashLog(w http.ResponseWriter, r *http.Request) {
	logPath := filepath.Join(s.cfg.DataDir, "crash.log")
	content, err := os.ReadFile(logPath)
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
	writeJSON(w, http.StatusOK, map[string]any{
		"entries":    lines,
		"size_bytes": len(content),
	})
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

	w.Header().Set("X-Orbit-Update-Target", target)
	w.Header().Set("X-Orbit-Update-Arch", arch)
	w.Header().Set("X-Orbit-Current-Version", currentVersion)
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
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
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
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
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

	plan := planner.Build(scan.ID, string(profile.Type), profile.NormalizedValue, scanProfile, s.reg)

	// Salva o plano no scan
	s.cfg.DB.SetScanPlan(r.Context(), scan.ID, plan.ToJSON())

	s.cfg.DB.AuditLog(r.Context(), "scan.analyzed", "scan", scan.ID, map[string]any{
		"target":  body.RawInput,
		"profile": scanProfile,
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
	// Body é opcional — ignora erros de decode (ex: body vazio)
	_ = json.NewDecoder(r.Body).Decode(&body)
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
	_ = json.NewDecoder(r.Body).Decode(&body)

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
	_ = json.NewDecoder(r.Body).Decode(&body)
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
	assets, err := s.cfg.DB.GetAssets(r.Context(), scanID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="assets-`+scanID[:8]+`.csv"`)
	fmt.Fprintf(w, "type,value,criticality,in_scope,first_seen,last_seen\n")
	for _, a := range assets {
		fmt.Fprintf(w, "%s,%s,%.2f,%v,%s,%s\n",
			a.Type, a.Value, a.Criticality, a.InScope, a.FirstSeen, a.LastSeen)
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
	scans, err := s.cfg.DB.ListScans(r.Context(), pidPtr)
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

	findingsA, err := s.cfg.DB.GetFindings(ctx, scanID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	findingsB, err := s.cfg.DB.GetFindings(ctx, otherID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	assetsA, err := s.cfg.DB.GetAssets(ctx, scanID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	assetsB, err := s.cfg.DB.GetAssets(ctx, otherID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	// Índice de títulos para findings
	titlesA := make(map[string]bool, len(findingsA))
	for _, f := range findingsA {
		titlesA[f.Title+"|"+f.AssetValue] = true
	}
	titlesB := make(map[string]bool, len(findingsB))
	for _, f := range findingsB {
		titlesB[f.Title+"|"+f.AssetValue] = true
	}

	var newFindings, fixedFindings []any
	for _, f := range findingsB {
		if !titlesA[f.Title+"|"+f.AssetValue] {
			newFindings = append(newFindings, f)
		}
	}
	for _, f := range findingsA {
		if !titlesB[f.Title+"|"+f.AssetValue] {
			fixedFindings = append(fixedFindings, f)
		}
	}

	// Assets comparados por value
	valuesA := make(map[string]bool, len(assetsA))
	for _, a := range assetsA {
		valuesA[a.Value] = true
	}
	valuesB := make(map[string]bool, len(assetsB))
	for _, a := range assetsB {
		valuesB[a.Value] = true
	}

	var newAssets, removedAssets []any
	for _, a := range assetsB {
		if !valuesA[a.Value] {
			newAssets = append(newAssets, a)
		}
	}
	for _, a := range assetsA {
		if !valuesB[a.Value] {
			removedAssets = append(removedAssets, a)
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"scan_a":           scanID,
		"scan_b":           otherID,
		"findings_new":     newFindings,
		"findings_fixed":   fixedFindings,
		"assets_new":       newAssets,
		"assets_removed":   removedAssets,
		"findings_a_count": len(findingsA),
		"findings_b_count": len(findingsB),
		"assets_a_count":   len(assetsA),
		"assets_b_count":   len(assetsB),
	})
}

func (s *Server) handleGetAssets(w http.ResponseWriter, r *http.Request) {
	assets, err := s.cfg.DB.GetAssetsPage(
		r.Context(),
		chi.URLParam(r, "id"),
		boundedQueryInt(r, "limit", 0, 0, 5000),
		boundedQueryInt(r, "offset", 0, 0, 1_000_000),
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, assets)
}

func (s *Server) handleGetAssetRelations(w http.ResponseWriter, r *http.Request) {
	rels, err := s.cfg.DB.GetAssetRelations(r.Context(), chi.URLParam(r, "id"))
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
		boundedQueryInt(r, "limit", 0, 0, 5000),
		boundedQueryInt(r, "offset", 0, 0, 1_000_000),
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
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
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
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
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
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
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
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	findings, err := s.cfg.DB.GetFindingByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "finding not found")
		return
	}
	title := fmt.Sprintf("[SECURITY] %s — %s", strings.ToUpper(findings.Severity), findings.Title)
	body2 := fmt.Sprintf("## Security Finding\n\n**Severity:** %s\n**Risk Score:** %.1f\n**Asset:** %s\n**Module:** %s\n\n### Description\n%s\n\n### Remediation\n%s\n\n---\n*Generated by ORBIT Security*",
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
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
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
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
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
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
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
	history, err := s.cfg.DB.GetReportHistory(r.Context(), chi.URLParam(r, "id"))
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
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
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

func (s *Server) handleSetModuleTimeout(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ModuleID   string `json:"module_id"`
		TimeoutSec int    `json:"timeout_sec"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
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
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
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
