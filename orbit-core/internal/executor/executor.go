package executor

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/orbit-security/orbit-core/internal/db"
	"github.com/orbit-security/orbit-core/internal/evidence"
	"github.com/orbit-security/orbit-core/internal/metrics"
	"github.com/orbit-security/orbit-core/internal/modules"
	"github.com/orbit-security/orbit-core/internal/planner"
	"github.com/orbit-security/orbit-core/internal/privacy"
	"github.com/orbit-security/orbit-core/internal/process"
	"github.com/orbit-security/orbit-core/internal/risk"
)

// EventEmitter publica eventos para o frontend via SSE ou webhook.
type EventEmitter interface {
	Emit(event string, payload any)
}

const minOutputPreviewEventInterval = 150 * time.Millisecond
const maxSuppressedOutputPreviewEvents = 25
const retryAuditTimeout = 2 * time.Second
const maxConcurrentStageModules = 4

// Executor orquestra a execução de um scan completo.
type Executor struct {
	DB      *db.DB
	Runner  *process.Runner
	Reg     *modules.Registry
	Emitter EventEmitter
	DataDir string

	// métricas do scan ativo
	activeMu      sync.RWMutex
	activeMetrics map[string]*metrics.ScanMetrics

	// pause/resume: scanID → canal de pausa (nil = não pausado)
	pauseMu    sync.Mutex
	pauseChans map[string]chan struct{}
}

// PauseScan suspende o próximo inter-stage de um scan.
func (e *Executor) PauseScan(scanID string) bool {
	e.pauseMu.Lock()
	defer e.pauseMu.Unlock()
	if e.pauseChans == nil {
		e.pauseChans = make(map[string]chan struct{})
	}
	if _, ok := e.pauseChans[scanID]; ok {
		return false // já pausado
	}
	e.pauseChans[scanID] = make(chan struct{})
	return true
}

// ResumeScan retoma um scan pausado.
func (e *Executor) ResumeScan(scanID string) bool {
	e.pauseMu.Lock()
	ch, ok := e.pauseChans[scanID]
	if ok {
		delete(e.pauseChans, scanID)
	}
	e.pauseMu.Unlock()
	if ok && ch != nil {
		close(ch)
	}
	return ok
}

// waitIfPaused bloqueia até que o scan seja retomado ou o ctx seja cancelado.
func (e *Executor) waitIfPaused(ctx context.Context, scanID string) {
	e.pauseMu.Lock()
	ch := e.pauseChans[scanID]
	e.pauseMu.Unlock()
	if ch == nil {
		return
	}
	e.Emitter.Emit("scan:paused", map[string]any{"scan_id": scanID, "reason": "user_requested"})
	select {
	case <-ch:
		e.Emitter.Emit("scan:resumed", map[string]any{"scan_id": scanID})
	case <-ctx.Done():
	}
}

// GetMetrics retorna snapshot das métricas de um scan ativo.
func (e *Executor) GetMetrics(scanID string) (metrics.Snapshot, bool) {
	e.activeMu.RLock()
	m, ok := e.activeMetrics[scanID]
	e.activeMu.RUnlock()
	if !ok {
		return metrics.Snapshot{}, false
	}
	return m.Snapshot(), true
}

// RetryModule reexecuta um único módulo num scan já concluído.
// Reconstrói o ScanContext a partir do estado atual do DB.
func (e *Executor) RetryModule(ctx context.Context, scan *db.Scan, moduleID string) error {
	mod, ok := e.Reg.Get(moduleID)
	if !ok {
		return fmt.Errorf("module %q not found in registry", moduleID)
	}

	target, err := e.DB.GetTargetByID(ctx, scan.TargetID)
	if err != nil {
		return fmt.Errorf("get target: %w", err)
	}

	scanCtx := buildScanContext(scan, target, e.DataDir)
	scanCtx.Context = ctx
	scanCtx.GlobalRateLimit = e.DB.GetScanRateLimit(ctx, scan.ID)
	e.attachModuleSettings(ctx, scanCtx)
	e.refreshContext(ctx, scan.ID, scanCtx)
	seedDirectTarget(scanCtx)

	m := metrics.New(scan.ID)
	e.activeMu.Lock()
	if e.activeMetrics == nil {
		e.activeMetrics = make(map[string]*metrics.ScanMetrics)
	}
	e.activeMetrics[scan.ID] = m
	e.activeMu.Unlock()
	defer func() {
		e.activeMu.Lock()
		delete(e.activeMetrics, scan.ID)
		e.activeMu.Unlock()
	}()

	e.Emitter.Emit("scan:module_retry_started", map[string]any{
		"scan_id":     scan.ID,
		"module_id":   moduleID,
		"module_name": mod.Name(),
	})
	e.auditModuleRetry(ctx, "scan.module_retry_started", scan.ID, moduleID, mod.Name(), nil)

	err = e.runModule(ctx, scan.ID, -1, mod, scanCtx, m)
	e.DB.UpdateScanCounts(ctx, scan.ID)
	if err != nil {
		e.auditModuleRetry(ctx, "scan.module_retry_failed", scan.ID, moduleID, mod.Name(), err)
	} else {
		e.auditModuleRetry(ctx, "scan.module_retry_completed", scan.ID, moduleID, mod.Name(), nil)
	}
	e.Emitter.Emit("scan:module_retry_completed", map[string]any{
		"scan_id":   scan.ID,
		"module_id": moduleID,
		"error":     errStr(err),
	})
	return err
}

func (e *Executor) auditModuleRetry(parent context.Context, action, scanID, moduleID, moduleName string, err error) {
	auditCtx, cancel := context.WithTimeout(context.WithoutCancel(parent), retryAuditTimeout)
	defer cancel()
	details := map[string]any{
		"module_id":   moduleID,
		"module_name": moduleName,
	}
	if err != nil {
		details["error"] = process.SanitizePreview(err.Error())
	}
	_ = e.DB.AuditLog(auditCtx, action, "scan", scanID, details)
}

func errStr(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

// Run executa um scan completo seguindo o plano.
func (e *Executor) Run(ctx context.Context, scanID string) error {
	scan, err := e.DB.GetScan(ctx, scanID)
	if err != nil {
		return fmt.Errorf("get scan: %w", err)
	}

	plan, err := planner.FromJSON(scan.Plan)
	if err != nil {
		return fmt.Errorf("parse plan: %w", err)
	}

	target, err := e.DB.GetTargetByID(ctx, scan.TargetID)
	if err != nil {
		return fmt.Errorf("get target: %w", err)
	}

	scanCtx := buildScanContext(scan, target, e.DataDir)
	scanCtx.Context = ctx
	scanCtx.GlobalRateLimit = e.DB.GetScanRateLimit(ctx, scan.ID)
	e.attachModuleSettings(ctx, scanCtx)

	// Inicializa métricas
	m := metrics.New(scanID)
	totalModules := 0
	for _, stage := range plan.Stages {
		totalModules += len(stage)
	}

	e.activeMu.Lock()
	if e.activeMetrics == nil {
		e.activeMetrics = make(map[string]*metrics.ScanMetrics)
	}
	e.activeMetrics[scanID] = m
	e.activeMu.Unlock()
	defer func() {
		e.activeMu.Lock()
		delete(e.activeMetrics, scanID)
		e.activeMu.Unlock()
	}()

	if err := e.DB.UpdateScanStatus(ctx, scanID, "running"); err != nil {
		return err
	}
	e.DB.AuditLog(ctx, "scan.started", "scan", scanID, map[string]any{
		"target_hash": privacy.Fingerprint("target", target.NormalizedValue),
		"target_type": target.Type,
	})

	// Módulos desabilitados pelo usuário
	disabledModules, _ := e.DB.GetDisabledModules(ctx, scanID)
	policy := planner.ResolveModulePolicy(plan, e.Reg, mapKeys(disabledModules))

	startTime := time.Now()

	for stageIdx, stage := range plan.Stages {
		slog.Info("executing stage", "scan_id", scanID, "stage", stageIdx, "modules", stage)

		// Pausa inter-stage se solicitado pelo usuário
		e.waitIfPaused(ctx, scanID)
		if ctx.Err() != nil {
			e.DB.UpdateScanStatus(context.Background(), scanID, "cancelled")
			return nil
		}

		if err := e.executeStage(ctx, scanID, stageIdx, stage, scanCtx, plan, m, totalModules, policy); err != nil {
			if ctx.Err() != nil {
				e.DB.UpdateScanStatus(context.Background(), scanID, "cancelled")
				return nil
			}
			slog.Error("stage error", "stage", stageIdx, "error", err)
		}
		if ctx.Err() != nil {
			e.DB.UpdateScanStatus(context.Background(), scanID, "cancelled")
			return nil
		}

		e.refreshContext(ctx, scanID, scanCtx)

		if stageIdx == 0 {
			seedDirectTarget(scanCtx)
			// Detecta wildcard DNS após o stage 0 (subdomain discovery).
			// Se ativo, módulos downstream podem ser mais conservadores.
			if scanCtx.RootDomain != "" {
				scanCtx.WildcardDNS = detectWildcardDNS(scanCtx.RootDomain)
				if scanCtx.WildcardDNS {
					slog.Warn("wildcard DNS detected — subdomain permutations may produce false positives",
						"scan_id", scanID, "domain", scanCtx.RootDomain)
					e.Emitter.Emit("scan:warn", map[string]any{
						"scan_id": scanID,
						"message": "Wildcard DNS detected for " + scanCtx.RootDomain +
							" — permutation results may include false positives",
					})
				}
			}
		}

		// Emite snapshot de métricas ao final de cada stage
		snap := m.Snapshot()
		e.Emitter.Emit("scan:metrics", map[string]any{
			"scan_id": scanID,
			"metrics": snap,
		})
	}
	if ctx.Err() != nil {
		e.DB.UpdateScanStatus(context.Background(), scanID, "cancelled")
		return nil
	}

	durationSecs := int(time.Since(startTime).Seconds())
	e.DB.CompleteScan(ctx, scanID, "completed", durationSecs)
	e.DB.UpdateScanCounts(ctx, scanID)

	updatedScan, _ := e.DB.GetScan(ctx, scanID)
	finalSnap := m.Snapshot()
	e.Emitter.Emit("scan:completed", map[string]any{
		"scan_id": scanID,
		"summary": updatedScan,
		"metrics": finalSnap,
	})
	e.DB.AuditLog(ctx, "scan.completed", "scan", scanID, map[string]any{
		"duration_secs":    durationSecs,
		"modules_executed": finalSnap.ModulesExecuted,
		"modules_skipped":  finalSnap.ModulesSkipped,
		"assets_found":     finalSnap.AssetsFound,
		"skip_rate":        finalSnap.SkipRate,
	})

	return nil
}

// executeStage executa todos os módulos de um estágio em paralelo.
func (e *Executor) executeStage(ctx context.Context, scanID string, stageIdx int, moduleIDs []string, scanCtx *modules.ScanContext, plan *planner.Plan, m *metrics.ScanMetrics, totalModules int, policy planner.ModulePolicyPreview) error {
	var wg sync.WaitGroup
	errs := make(chan error, len(moduleIDs))
	stageSlots := make(chan struct{}, stageConcurrencyLimit(len(moduleIDs)))

	m.RecordStart("", totalModules)

	slog.Info("stage starting",
		"scan_id", scanID,
		"stage", stageIdx,
		"modules_count", len(moduleIDs),
		"ctx_subdomains", len(scanCtx.Subdomains),
		"ctx_ips", len(scanCtx.IPs),
		"ctx_web_endpoints", len(scanCtx.WebEndpoints),
		"ctx_root_domain", scanCtx.RootDomain,
	)

moduleLoop:
	for _, modID := range moduleIDs {
		mod, ok := e.Reg.Get(modID)
		if !ok {
			slog.Warn("module not found in registry", "scan_id", scanID, "module_id", modID)
			e.skipModule(ctx, scanID, modID, modID, "module not registered", stageIdx, m)
			continue
		}

		// Módulo desabilitado manualmente pelo usuário
		if policy.IsUserDisabled(modID) {
			e.skipModule(ctx, scanID, modID, mod.Name(), "disabled by user", stageIdx, m)
			continue
		}

		if block, ok := policy.BlockFor(modID); ok {
			e.skipModule(ctx, scanID, modID, mod.Name(), block.Reason, stageIdx, m)
			continue
		}

		if !preconditionsMet(mod, scanCtx) {
			reason := preconditionReason(mod, scanCtx)
			slog.Info("module skipped — preconditions not met",
				"scan_id", scanID,
				"module", modID,
				"reason", reason,
				"ctx_subdomains", len(scanCtx.Subdomains),
				"ctx_ips", len(scanCtx.IPs),
				"ctx_web_endpoints", len(scanCtx.WebEndpoints),
			)
			e.skipModule(ctx, scanID, modID, mod.Name(), reason, stageIdx, m)
			continue
		}

		if !acquireStageSlot(ctx, stageSlots) {
			errs <- ctx.Err()
			break moduleLoop
		}
		wg.Add(1)
		go func(mod modules.Module) {
			defer wg.Done()
			defer func() { <-stageSlots }()
			if err := e.runModule(ctx, scanID, stageIdx, mod, scanCtx, m); err != nil {
				errs <- fmt.Errorf("module %s: %w", mod.ID(), err)
			}
		}(mod)
	}

	wg.Wait()
	close(errs)

	for err := range errs {
		slog.Error("module error in stage", "scan_id", scanID, "stage", stageIdx, "error", err)
	}

	slog.Info("stage completed",
		"scan_id", scanID,
		"stage", stageIdx,
		"ctx_subdomains_after", len(scanCtx.Subdomains),
		"ctx_ips_after", len(scanCtx.IPs),
		"ctx_web_endpoints_after", len(scanCtx.WebEndpoints),
	)

	return nil
}

func stageConcurrencyLimit(moduleCount int) int {
	if moduleCount <= 1 {
		return 1
	}
	if moduleCount < maxConcurrentStageModules {
		return moduleCount
	}
	return maxConcurrentStageModules
}

func acquireStageSlot(ctx context.Context, slots chan struct{}) bool {
	select {
	case slots <- struct{}{}:
		return true
	case <-ctx.Done():
		return false
	}
}

func (e *Executor) skipModule(ctx context.Context, scanID, moduleID, moduleName, reason string, stageIdx int, m *metrics.ScanMetrics) {
	if job, err := e.DB.CreateScanJob(ctx, scanID, moduleID, moduleName); err == nil {
		_ = e.DB.SetJobSkipped(ctx, job.ID, reason, 0)
	}
	m.RecordSkipped(moduleID, moduleName, reason, stageIdx)
	e.Emitter.Emit("scan:module_skipped", map[string]any{
		"scan_id":     scanID,
		"module_id":   moduleID,
		"module_name": moduleName,
		"reason":      reason,
		"stage":       stageIdx,
	})
}

// preconditionReason explica por que um módulo foi skipped.
func preconditionReason(mod modules.Module, ctx *modules.ScanContext) string {
	for _, key := range mod.Preconditions() {
		switch key {
		case modules.KeyRootDomain:
			if ctx.RootDomain == "" {
				return "root_domain not available"
			}
		case modules.KeySubdomains:
			if len(ctx.Subdomains) == 0 && ctx.TargetType != "domain" {
				return "no subdomains discovered yet"
			}
		case modules.KeyIPs:
			if len(ctx.IPs) == 0 {
				return "no IPs resolved yet"
			}
		case modules.KeyWebEndpoints:
			if len(ctx.WebEndpoints) == 0 && len(ctx.Subdomains) == 0 && len(ctx.IPs) == 0 && ctx.RootDomain == "" {
				return "no web endpoints or hosts available"
			}
		}
	}
	return "precondition not met"
}

// runModule executa um módulo individual.
func (e *Executor) runModule(ctx context.Context, scanID string, stageIdx int, mod modules.Module, scanCtx *modules.ScanContext, m *metrics.ScanMetrics) error {
	job, err := e.DB.CreateScanJob(ctx, scanID, mod.ID(), mod.Name())
	if err != nil {
		return err
	}

	startedAt := time.Now()
	e.DB.SetJobStarted(ctx, job.ID)
	e.Emitter.Emit("scan:module_started", map[string]any{
		"scan_id":     scanID,
		"module_id":   mod.ID(),
		"module_name": mod.Name(),
		"stage":       stageIdx,
	})

	stdinLines := buildStdin(mod, scanCtx)

	slog.Info("module starting",
		"scan_id", scanID,
		"module", mod.ID(),
		"stage", stageIdx,
		"stdin_lines", len(stdinLines),
		"produces", fmt.Sprintf("%v", mod.Produces()),
	)

	outputsCount := 0
	outputPreviewLimiter := outputPreviewEventLimiter{}
	handler := func(output *modules.Output) {
		outputsCount++
		e.processOutput(ctx, scanID, job.ID, mod, output, scanCtx, m)
		if outputPreviewLimiter.shouldEmit(time.Now()) {
			e.Emitter.Emit("scan:output", map[string]any{
				"scan_id":   scanID,
				"module_id": mod.ID(),
				"preview":   outputPreview(output),
			})
		}
	}

	customTimeout := e.DB.GetModuleTimeout(ctx, mod.ID())
	result, runErr := e.Runner.RunWithTimeout(ctx, mod, scanCtx, stdinLines, handler, customTimeout)
	durationMs := time.Since(startedAt).Milliseconds()

	status := "completed"
	var exitCodePtr *int
	var errMsg *string

	stderrPreview := ""
	stdoutPreview := ""
	resolvedBinary := ""
	commandPreview := ""
	processID := 0
	if result != nil {
		stderrPreview = truncate(result.Stderr, 2048)
		stdoutPreview = truncate(result.StdoutPreview, 2048)
		resolvedBinary = result.ResolvedBinary
		commandPreview = result.CommandPreview
		processID = result.ProcessID
		ec := result.ExitCode
		exitCodePtr = &ec
	}

	if runErr != nil {
		if errors.Is(runErr, process.ErrBinaryNotFound) {
			skipReason := "binary not installed: " + mod.BinaryName()
			slog.Warn("module skipped — binary not installed",
				"scan_id", scanID,
				"module", mod.ID(),
				"stage", stageIdx,
			)
			m.RecordSkipped(mod.ID(), mod.Name(), skipReason, stageIdx)
			e.DB.UpdateJobStatusFull(ctx, job.ID, "skipped", nil, nil, false, 0, int(durationMs),
				"", "", "", len(stdinLines), "", 0)
			e.DB.SetJobSkipped(ctx, job.ID, skipReason, int(durationMs))
			e.Emitter.Emit("scan:module_completed", map[string]any{
				"scan_id":         scanID,
				"module_id":       mod.ID(),
				"module_name":     mod.Name(),
				"outputs_count":   0,
				"status":          "skipped",
				"exit_code":       -1,
				"timed_out":       false,
				"skipped":         true,
				"skip_reason":     skipReason,
				"duration_ms":     durationMs,
				"stage":           stageIdx,
				"resolved_binary": "",
				"stdout_preview":  "",
				"command_preview": "",
				"process_id":      0,
			})
			return nil
		}
		status = "failed"
		msg := runErr.Error()
		errMsg = &msg
		slog.Error("module failed",
			"scan_id", scanID,
			"module", mod.ID(),
			"stage", stageIdx,
			"duration_ms", durationMs,
			"error", msg,
		)
		m.RecordFailed(mod.ID(), mod.Name(), msg, stageIdx, durationMs)
	} else {
		if result != nil {
			if result.TimedOut {
				status = "timed_out"
				slog.Warn("module timed out",
					"scan_id", scanID,
					"module", mod.ID(),
					"stage", stageIdx,
					"duration_ms", durationMs,
					"outputs", outputsCount,
				)
			}
		}
		slog.Info("module completed",
			"scan_id", scanID,
			"module", mod.ID(),
			"stage", stageIdx,
			"duration_ms", durationMs,
			"outputs", outputsCount,
			"status", status,
		)
		m.RecordCompleted(mod.ID(), mod.Name(), stageIdx, durationMs, int64(outputsCount))
	}

	e.DB.UpdateJobStatusFull(ctx, job.ID, status, exitCodePtr, errMsg,
		result != nil && result.TimedOut, outputsCount, int(durationMs),
		stderrPreview, stdoutPreview, resolvedBinary, len(stdinLines),
		commandPreview, processID)
	e.DB.UpdateScanCounts(ctx, scanID)

	exitCode := -1
	if exitCodePtr != nil {
		exitCode = *exitCodePtr
	}
	e.Emitter.Emit("scan:module_completed", map[string]any{
		"scan_id":         scanID,
		"module_id":       mod.ID(),
		"module_name":     mod.Name(),
		"outputs_count":   outputsCount,
		"status":          status,
		"exit_code":       exitCode,
		"timed_out":       result != nil && result.TimedOut,
		"duration_ms":     durationMs,
		"stage":           stageIdx,
		"resolved_binary": resolvedBinary,
		"stderr_preview":  stderrPreview,
		"stdout_preview":  stdoutPreview,
		"command_preview": commandPreview,
		"process_id":      processID,
		"stdin_count":     len(stdinLines),
	})

	return runErr
}

// truncate limita uma string a max bytes.
func truncate(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max-1] + "…"
}

func (e *Executor) processOutput(ctx context.Context, scanID, jobID string, mod modules.Module, output *modules.Output, scanCtx *modules.ScanContext, m *metrics.ScanMetrics) {
	switch output.Type {
	case modules.OutputTech:
		// Tecnologias detectadas (whatweb) → salva como asset com properties
		fingerprint := assetFingerprint("tech", output.Value)
		asset, err := e.DB.UpsertAsset(ctx, scanID, "tech", output.Value, fingerprint, output.Properties, true)
		if err != nil {
			slog.Error("upsert tech asset", "error", err)
			return
		}
		e.Emitter.Emit("scan:asset", map[string]any{"scan_id": scanID, "asset": asset})

	case modules.OutputSecret:
		if output.Finding == nil {
			return
		}
		output.Finding.Severity = "critical"
		if output.Finding.Confidence == "" {
			output.Finding.Confidence = "high"
		}
		syntheticOutput := &modules.Output{Type: modules.OutputFinding, Finding: output.Finding}
		e.processOutput(ctx, scanID, jobID, mod, syntheticOutput, scanCtx, m)

	case modules.OutputAsset, modules.OutputURL:
		assetType := output.AssetType
		if output.Type == modules.OutputURL {
			assetType = "url"
		}
		fingerprint := assetFingerprint(assetType, output.Value)
		asset, err := e.DB.UpsertAsset(ctx, scanID, assetType, output.Value, fingerprint, output.Properties, true)
		if err != nil {
			slog.Error("upsert asset", "error", err)
			return
		}
		m.RecordAsset()
		e.updateContext(scanCtx, output)
		e.Emitter.Emit("scan:asset", map[string]any{
			"scan_id":   scanID,
			"asset":     asset,
			"module_id": mod.ID(),
		})

	case modules.OutputFinding:
		if output.Finding == nil {
			return
		}
		f := output.Finding
		// Calcula risk score
		scoreResult := risk.Score(risk.ScoreInput{
			Severity:     f.Severity,
			CveIDs:       f.CveIDs,
			Confidence:   f.Confidence,
			AssetValue:   f.Host,
			AssetType:    "host",
			IsEdgeFacing: true,
		})

		cveJSON, _ := json.Marshal(f.CveIDs)
		cweJSON, _ := json.Marshal(f.CweIDs)
		refsJSON, _ := json.Marshal(f.References)
		tagsJSON, _ := json.Marshal(f.Tags)
		metadataJSON, _ := json.Marshal(map[string]any{
			"risk_score": scoreResult,
		})

		finding := &db.Finding{
			ID:          uuid.NewString(),
			ScanID:      scanID,
			ScanJobID:   &jobID,
			Type:        "vulnerability",
			Title:       f.Title,
			Description: f.Description,
			Severity:    f.Severity,
			RiskScore:   scoreResult.Total,
			Confidence:  f.Confidence,
			CveIDs:      string(cveJSON),
			CweIDs:      string(cweJSON),
			References:  string(refsJSON),
			Tags:        string(tagsJSON),
			Metadata:    string(metadataJSON),
			ModuleID:    mod.ID(),
			Status:      "open",
		}
		if f.TemplateID != "" {
			finding.TemplateID = &f.TemplateID
		}
		if f.Remediation != "" {
			finding.Remediation = &f.Remediation
		}

		// Dedup: evita inserir o mesmo finding (título+módulo+host) duas vezes no mesmo scan
		if dupID, _ := e.DB.FindDuplicateFinding(ctx, scanID, mod.ID(), f.Title, f.Host); dupID != "" {
			slog.Debug("duplicate finding skipped", "scan_id", scanID, "module", mod.ID(), "title", f.Title)
			return
		}

		if err := e.DB.InsertFinding(ctx, finding); err != nil {
			slog.Error("insert finding", "error", err)
			return
		}
		if count, err := evidence.StoreFinding(ctx, e.DB, e.DataDir, finding, f); err != nil {
			slog.Warn("store finding evidence", "finding_id", finding.ID, "error", err)
		} else {
			finding.EvidenceCount = count
		}
		m.RecordFinding()

		findingOut := *finding
		findingOut.AssetValue = f.Host
		e.Emitter.Emit("scan:finding", map[string]any{
			"scan_id": scanID,
			"finding": findingOut,
		})
	}
}

func (e *Executor) refreshContext(ctx context.Context, scanID string, scanCtx *modules.ScanContext) {
	assets, err := e.DB.GetAssets(ctx, scanID)
	if err != nil {
		return
	}
	// Realloca slices e sets a partir do estado persistido no DB
	subdomains := make([]string, 0, len(assets))
	ips := make([]string, 0, len(assets)/4+1)
	webEndpoints := make([]string, 0, len(assets))
	seenSub := make(map[string]struct{}, len(assets))
	seenIP := make(map[string]struct{}, len(assets)/4+1)
	seenEP := make(map[string]struct{}, len(assets))
	for _, a := range assets {
		switch a.Type {
		case "subdomain":
			subdomains = append(subdomains, a.Value)
			seenSub[a.Value] = struct{}{}
		case "ip":
			ips = append(ips, a.Value)
			seenIP[a.Value] = struct{}{}
		case "url":
			webEndpoints = append(webEndpoints, a.Value)
			seenEP[a.Value] = struct{}{}
		}
	}
	scanCtx.Subdomains = subdomains
	scanCtx.IPs = ips
	scanCtx.WebEndpoints = webEndpoints
	scanCtx.SeenSubdomains = seenSub
	scanCtx.SeenIPs = seenIP
	scanCtx.SeenEndpoints = seenEP
}

func (e *Executor) updateContext(scanCtx *modules.ScanContext, output *modules.Output) {
	v := output.Value
	switch output.AssetType {
	case "subdomain":
		if _, exists := scanCtx.SeenSubdomains[v]; exists {
			return
		}
		// Scope check: subdomínio deve pertencer ao root domain do alvo.
		// Isso impede que third-party subdomains (CDN, analytics, 3rd-party scripts)
		// entrem no contexto e alimentem módulos de ataque downstream.
		if scanCtx.RootDomain != "" && !isSubdomainInScope(v, scanCtx.RootDomain) {
			slog.Debug("subdomain out of scope — skipped from context",
				"subdomain_hash", privacy.Fingerprint("subdomain", v),
				"root_hash", privacy.Fingerprint("root", scanCtx.RootDomain))
			return
		}
		// Wildcard DNS: se o domínio tem wildcard DNS ativo, qualquer subdomínio
		// resolve — não podemos confiar em subdomínios sem confirmação DNS ativa (dnsx).
		// Apenas bloqueia a promoção ao contexto; o asset ainda é persistido no DB
		// para inspeção manual, mas não alimenta httpx/nuclei.
		if scanCtx.WildcardDNS && !isWildcardConfirmed(v, output) {
			slog.Debug("wildcard DNS active — subdomain not promoted to context without DNS confirmation",
				"subdomain_hash", privacy.Fingerprint("subdomain", v))
			return
		}
		scanCtx.SeenSubdomains[v] = struct{}{}
		scanCtx.Subdomains = append(scanCtx.Subdomains, v)
	case "ip":
		if _, exists := scanCtx.SeenIPs[v]; exists {
			return
		}
		scanCtx.SeenIPs[v] = struct{}{}
		scanCtx.IPs = append(scanCtx.IPs, v)
	case "url":
		if _, exists := scanCtx.SeenEndpoints[v]; exists {
			return
		}
		// Scope check para URLs: o host deve pertencer ao root domain.
		if scanCtx.RootDomain != "" && !isURLInScope(v, scanCtx.RootDomain) {
			slog.Debug("url out of scope — skipped from context",
				"url_hash", privacy.Fingerprint("url", v),
				"root_hash", privacy.Fingerprint("root", scanCtx.RootDomain))
			return
		}
		scanCtx.SeenEndpoints[v] = struct{}{}
		scanCtx.WebEndpoints = append(scanCtx.WebEndpoints, v)
	}
}

// isSubdomainInScope verifica se o subdomínio pertence ao root domain do alvo.
// Aceita: "api.acme.com" quando root="acme.com"; rejeita "evil.com".
func isSubdomainInScope(subdomain, rootDomain string) bool {
	sub := strings.ToLower(strings.TrimSpace(subdomain))
	root := strings.ToLower(strings.TrimSpace(rootDomain))
	if root == "" {
		return true // sem root domain definido, aceita tudo
	}
	return sub == root || strings.HasSuffix(sub, "."+root)
}

// isURLInScope verifica se o host da URL pertence ao root domain.
func isURLInScope(rawURL, rootDomain string) bool {
	u, err := url.Parse(rawURL)
	if err != nil || u.Host == "" {
		return true // URL inválida — deixa passar, será filtrada no módulo
	}
	host := strings.ToLower(u.Hostname()) // remove porta se houver
	return isSubdomainInScope(host, rootDomain)
}

// isWildcardConfirmed retorna true se o output tem evidência de confirmação DNS ativa.
// Módulos como dnsx e subfinder com IP resolvido têm essa confirmação;
// módulos puramente passivos (simplerecon, openssl SANs) não têm.
func isWildcardConfirmed(subdomain string, output *modules.Output) bool {
	if output.Properties == nil {
		return false
	}
	src, _ := output.Properties["source"].(string)
	// Fontes que confirmam resolução DNS ativa
	confirmedSources := []string{"dnsx", "dnsx_a", "dnsx_aaaa", "subfinder_resolved", "naabu"}
	for _, s := range confirmedSources {
		if src == s {
			return true
		}
	}
	// IP presente no output = subfinder com resolução inline
	if ip, _ := output.Properties["ip"].(string); ip != "" {
		return true
	}
	return false
}

func buildScanContext(scan *db.Scan, target *db.Target, dataDir string) *modules.ScanContext {
	scanCtx := &modules.ScanContext{
		ScanID:         scan.ID,
		TargetType:     target.Type,
		TargetValue:    target.NormalizedValue,
		RootDomain:     extractRootDomain(target.NormalizedValue, target.Type),
		RawInput:       target.RawInput,
		Profile:        scan.Profile,
		DataDir:        dataDir,
		SeenSubdomains: make(map[string]struct{}, 128),
		SeenIPs:        make(map[string]struct{}, 32),
		SeenEndpoints:  make(map[string]struct{}, 256),
	}
	seedDirectTarget(scanCtx)

	return scanCtx
}

func (e *Executor) attachModuleSettings(ctx context.Context, scanCtx *modules.ScanContext) {
	if e == nil || e.DB == nil || scanCtx == nil {
		return
	}
	settings, err := e.DB.GetAllModuleSettings(ctx)
	if err != nil {
		slog.Warn("load module settings", "error", err)
		return
	}
	scanCtx.ModuleOptions = make(map[string]map[string]any, len(settings))
	scanCtx.ModuleSecrets = make(map[string]map[string]string, len(settings))
	for moduleID, value := range settings {
		if len(value.Options) > 0 {
			options := make(map[string]any, len(value.Options))
			for key, option := range value.Options {
				options[key] = option
			}
			scanCtx.ModuleOptions[moduleID] = options
		}
		if len(value.Secrets) > 0 {
			secrets := make(map[string]string, len(value.Secrets))
			for key, secret := range value.Secrets {
				if strings.TrimSpace(secret) != "" {
					secrets[key] = secret
				}
			}
			if len(secrets) > 0 {
				scanCtx.ModuleSecrets[moduleID] = secrets
			}
		}
	}
}

func extractRootDomain(value, targetType string) string {
	switch targetType {
	case "domain":
		return value
	case "subdomain":
		return apexDomain(value)
	case "url":
		// extrai host da URL, sem porta
		if idx := strings.Index(value, "://"); idx >= 0 {
			rest := value[idx+3:]
			if slash := strings.Index(rest, "/"); slash >= 0 {
				rest = rest[:slash]
			}
			// remove porta se houver
			if colon := strings.LastIndex(rest, ":"); colon >= 0 {
				rest = rest[:colon]
			}
			return rest
		}
	}
	return value
}

var commonTwoLevelPublicSuffixes = map[string]struct{}{
	"com.br": {}, "net.br": {}, "org.br": {}, "gov.br": {}, "edu.br": {}, "mil.br": {}, "jus.br": {},
	"adv.br": {}, "eng.br": {}, "med.br": {}, "art.br": {}, "blog.br": {}, "inf.br": {}, "tv.br": {},
	"co.uk": {}, "org.uk": {}, "ac.uk": {}, "gov.uk": {},
	"com.au": {}, "net.au": {}, "org.au": {},
	"com.mx": {}, "com.ar": {}, "com.co": {}, "com.pe": {},
	"co.jp": {}, "com.sg": {}, "com.tr": {}, "com.cn": {},
}

func apexDomain(host string) string {
	cleaned := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(host), "."))
	parts := strings.Split(cleaned, ".")
	if len(parts) <= 2 {
		return cleaned
	}
	lastTwo := strings.Join(parts[len(parts)-2:], ".")
	if _, ok := commonTwoLevelPublicSuffixes[lastTwo]; ok && len(parts) >= 3 {
		return strings.Join(parts[len(parts)-3:], ".")
	}
	return lastTwo
}

func preconditionsMet(mod modules.Module, ctx *modules.ScanContext) bool {
	for _, key := range mod.Preconditions() {
		switch key {
		case modules.KeyRootDomain:
			if ctx.RootDomain == "" {
				return false
			}
		case modules.KeySubdomains:
			if len(ctx.Subdomains) > 0 || ctx.TargetType == "domain" {
				continue
			}
			if ctx.TargetType == "url" && len(ctx.WebEndpoints) > 0 {
				continue
			}
			if ctx.TargetType == "ip" && len(ctx.IPs) > 0 {
				continue
			}
			return false
		case modules.KeyIPs:
			if len(ctx.IPs) == 0 {
				return false
			}
		case modules.KeyWebEndpoints:
			// Aceita endpoints ou subdomains/IPs como fallback —
			// módulos de stage 2/3 podem receber subdomains quando httpx skippou
			if len(ctx.WebEndpoints) == 0 && len(ctx.Subdomains) == 0 && len(ctx.IPs) == 0 && ctx.RootDomain == "" {
				return false
			}
		}
	}
	return true
}

func seedDirectTarget(ctx *modules.ScanContext) {
	targetValue := ctx.TargetValue
	if targetValue == "" {
		targetValue = ctx.RawInput
	}
	if targetValue == "" {
		return
	}

	switch ctx.TargetType {
	case "domain", "subdomain":
		if targetValue == "" {
			targetValue = ctx.RootDomain
		}
		if ctx.SeenSubdomains == nil {
			ctx.SeenSubdomains = make(map[string]struct{}, 8)
		}
		ctx.SeenSubdomains[targetValue] = struct{}{}
		if !containsString(ctx.Subdomains, targetValue) {
			ctx.Subdomains = append(ctx.Subdomains, targetValue)
		}
	case "ip":
		if ctx.SeenIPs == nil {
			ctx.SeenIPs = make(map[string]struct{}, 8)
		}
		ctx.SeenIPs[targetValue] = struct{}{}
		if !containsString(ctx.IPs, targetValue) {
			ctx.IPs = append(ctx.IPs, targetValue)
		}
	case "url":
		if ctx.SeenEndpoints == nil {
			ctx.SeenEndpoints = make(map[string]struct{}, 8)
		}
		ctx.SeenEndpoints[targetValue] = struct{}{}
		if !containsString(ctx.WebEndpoints, targetValue) {
			ctx.WebEndpoints = append(ctx.WebEndpoints, targetValue)
		}
	}
}

func containsString(values []string, want string) bool {
	for _, value := range values {
		if value == want {
			return true
		}
	}
	return false
}

// detectWildcardDNS verifica se *.domain resolve para qualquer IP.
// Usa dois probes com nomes aleatórios — se ambos resolverem para IPs,
// é quase certo que há wildcard DNS ativo. Um único probe pode dar FP
// se o host aleatório existir de fato (extremamente raro mas possível).
func detectWildcardDNS(domain string) bool {
	probes := []string{
		fmt.Sprintf("orbit-probe-a7f2x9.%s", domain),
		fmt.Sprintf("orbit-probe-k3m8q1.%s", domain),
	}
	confirmed := 0
	for _, probe := range probes {
		addrs, err := net.LookupHost(probe)
		if err == nil && len(addrs) > 0 {
			confirmed++
		}
	}
	// Ambos os probes resolveram → wildcard confirmado
	return confirmed == 2
}

func mapKeys(values map[string]bool) []string {
	keys := make([]string, 0, len(values))
	for key, enabled := range values {
		if enabled {
			keys = append(keys, key)
		}
	}
	return keys
}

// buildStdin constrói as linhas de stdin para módulos que leem de stdin.
func buildStdin(mod modules.Module, ctx *modules.ScanContext) []string {
	switch mod.ID() {
	case "web.waybackurls":
		// waybackurls aceita um domínio por linha via stdin.
		// Se já há subdomínios descobertos (stage 0 concluído), envia todos eles
		// para cobrir cada sub no histórico do Wayback Machine/Common Crawl.
		// Fallback para root domain quando executado antes do discovery.
		if len(ctx.Subdomains) > 0 {
			return ctx.Subdomains
		}
		if ctx.RootDomain != "" {
			return []string{ctx.RootDomain}
		}
		if ctx.RawInput != "" {
			return []string{ctx.RawInput}
		}
	case "web.paramspider":
		// paramspider -l <file>: envia todos os subdomínios descobertos para cobrir
		// cada sub no histórico de parâmetros. Se não há subdomínios ainda,
		// BuildCommand usa -d <root> diretamente (sem stdin).
		if len(ctx.Subdomains) > 1 {
			return ctx.Subdomains
		}
	case "recon.dnsx", "scan.naabu":
		if len(ctx.Subdomains) > 0 {
			return ctx.Subdomains
		}
		if len(ctx.IPs) > 0 {
			return ctx.IPs
		}
		if ctx.RootDomain != "" {
			return []string{ctx.RootDomain}
		}
	case "web.httpx":
		// Prefere WebEndpoints (inclui host:port do naabu e URLs do waybackurls/paramspider)
		// para garantir que portas não-padrão (8080, 8443, etc.) sejam testadas.
		// Fallback para subdomains quando ainda não há endpoints — httpx testa 80/443 por padrão.
		if len(ctx.WebEndpoints) > 0 {
			return ctx.WebEndpoints
		}
		if len(ctx.Subdomains) > 0 {
			return ctx.Subdomains
		}
		if len(ctx.IPs) > 0 {
			return ctx.IPs
		}
		if ctx.RootDomain != "" {
			return []string{ctx.RootDomain}
		}
	case "web.arjun":
		// arjun recebe os endpoints por arquivo temporário via placeholder de stdin.
		if len(ctx.WebEndpoints) > 0 {
			return ctx.WebEndpoints
		}
		if ctx.RootDomain != "" {
			return []string{"https://" + ctx.RootDomain}
		}
	case "web.katana":
		// katana precisa de endpoints raiz (scheme+host) para crawling.
		// Enviar URLs com path/params faz o katana crawlar sub-árvores
		// isoladas em vez da raiz, perdendo cobertura e terminando muito rápido.
		return rootEndpoints(ctx.WebEndpoints, ctx.Subdomains, ctx.RootDomain)
	case "web.corsy":
		// corsy testa CORS por origem (host), não por URL individual.
		// Enviar 466 URLs com paths distintos do mesmo host é trabalho duplicado.
		// Usa rootEndpoints para deduplicar por scheme+host.
		return rootEndpoints(ctx.WebEndpoints, ctx.Subdomains, ctx.RootDomain)
	case "web.uro", "web.unfurl", "web.testssl":
		// stage 2: consomem endpoints reais do httpx; fallback para subdomains se httpx skipou
		if len(ctx.WebEndpoints) > 0 {
			return ctx.WebEndpoints
		}
		if len(ctx.Subdomains) > 0 {
			endpoints := make([]string, 0, len(ctx.Subdomains))
			for _, s := range ctx.Subdomains {
				endpoints = append(endpoints, "https://"+s)
			}
			return endpoints
		}
		if ctx.RootDomain != "" {
			return []string{"https://" + ctx.RootDomain}
		}
	case "web.kxss", "web.dalfox":
		// kxss e dalfox só são úteis em URLs com query params (parâmetros refletidos/XSS).
		// Enviar endpoints raiz gera i/o timeout e work desperdiçado.
		// Cap de 200 URLs para evitar timeout em targets grandes.
		return urlsWithParams(ctx.WebEndpoints, 200)
	case "web.nuclei", "web.wpscan":
		// nuclei e wpscan funcionam em qualquer endpoint — sem filtro de params.
		if len(ctx.WebEndpoints) > 0 {
			return ctx.WebEndpoints
		}
		if len(ctx.Subdomains) > 0 {
			endpoints := make([]string, 0, len(ctx.Subdomains))
			for _, s := range ctx.Subdomains {
				endpoints = append(endpoints, "https://"+s)
			}
			return endpoints
		}
		if ctx.RootDomain != "" {
			return []string{"https://" + ctx.RootDomain}
		}
	}
	return nil
}

// assetFingerprint gera um fingerprint estável para deduplicação no DB.
// Para URLs: normaliza scheme (http→https quando há porta 443, remove www. prefixo,
// remove trailing slash do path raiz) antes de hashear — evita duplicatas por
// variações de scheme ou formatação que representam o mesmo recurso.
func assetFingerprint(assetType, value string) string {
	normalized := normalizeAssetValue(assetType, value)
	h := sha256.Sum256([]byte(assetType + ":" + strings.ToLower(normalized)))
	return fmt.Sprintf("%x", h[:8])
}

// normalizeAssetValue normaliza o valor de um asset para deduplicação.
func normalizeAssetValue(assetType, value string) string {
	switch assetType {
	case "url":
		return normalizeURLForFingerprint(value)
	case "subdomain":
		// Remove trailing dot (FQDN notation) e lowercase
		return strings.ToLower(strings.TrimSuffix(strings.TrimSpace(value), "."))
	default:
		return strings.TrimSpace(value)
	}
}

// normalizeURLForFingerprint normaliza uma URL para fingerprint de deduplicação.
// Regras:
//  1. Lowercase no scheme e host
//  2. Remove porta padrão (:80 em http, :443 em https)
//  3. Remove trailing slash do path raiz apenas
//  4. Remove www. prefix do host (www.acme.com == acme.com para dedup)
//  5. Mantém path, query e fragment intactos
func normalizeURLForFingerprint(rawURL string) string {
	u, err := url.Parse(rawURL)
	if err != nil {
		return rawURL
	}
	host := strings.ToLower(u.Hostname())
	port := u.Port()

	// Remove porta padrão
	if (u.Scheme == "https" && port == "443") || (u.Scheme == "http" && port == "80") {
		port = ""
	}
	if port != "" {
		host = host + ":" + port
	}

	// Remove www. para deduplicação (www.acme.com e acme.com são o mesmo alvo)
	host = strings.TrimPrefix(host, "www.")

	// Path: remove trailing slash apenas no path raiz
	path := u.Path
	if path == "/" {
		path = ""
	}

	// Reconstrói URL normalizada
	result := u.Scheme + "://" + host + path
	if u.RawQuery != "" {
		result += "?" + u.RawQuery
	}
	return result
}

// rootEndpoints retorna endpoints raiz únicos (scheme+host) para crawlers como katana.
// Enviar URLs com path/query faz o crawler começar em sub-árvores isoladas
// em vez da raiz, perdendo cobertura e encerrando prematuramente.
func rootEndpoints(webEndpoints, subdomains []string, rootDomain string) []string {
	seen := make(map[string]struct{})
	var out []string
	for _, ep := range webEndpoints {
		u, err := url.Parse(ep)
		if err != nil || u.Host == "" {
			continue
		}
		root := u.Scheme + "://" + u.Host
		if _, dup := seen[root]; !dup {
			seen[root] = struct{}{}
			out = append(out, root)
		}
	}
	if len(out) > 0 {
		return out
	}
	for _, s := range subdomains {
		ep := "https://" + s
		if _, dup := seen[ep]; !dup {
			seen[ep] = struct{}{}
			out = append(out, ep)
		}
	}
	if len(out) > 0 {
		return out
	}
	if rootDomain != "" {
		return []string{"https://" + rootDomain}
	}
	return nil
}

// urlsWithParams retorna até max URLs que contêm query parameters.
// kxss/dalfox são inúteis em endpoints sem params e entram em timeout
// quando recebem centenas de URLs raiz.
func urlsWithParams(endpoints []string, max int) []string {
	out := make([]string, 0, min(max, len(endpoints)))
	for _, ep := range endpoints {
		if len(out) >= max {
			break
		}
		u, err := url.Parse(ep)
		if err != nil || u.RawQuery == "" {
			continue
		}
		out = append(out, ep)
	}
	return out
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func outputPreview(output *modules.Output) string {
	if output.Finding != nil {
		return process.SanitizePreview(fmt.Sprintf("[%s] %s", output.Finding.Severity, output.Finding.Title))
	}
	return process.SanitizePreview(output.Value)
}

type outputPreviewEventLimiter struct {
	lastEmit   time.Time
	suppressed int
}

func (l *outputPreviewEventLimiter) shouldEmit(now time.Time) bool {
	if l.lastEmit.IsZero() ||
		now.Sub(l.lastEmit) >= minOutputPreviewEventInterval ||
		l.suppressed >= maxSuppressedOutputPreviewEvents {
		l.lastEmit = now
		l.suppressed = 0
		return true
	}
	l.suppressed++
	return false
}
