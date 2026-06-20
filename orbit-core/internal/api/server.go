package api

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"runtime/debug"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/orbit-security/orbit-core/internal/db"
	"github.com/orbit-security/orbit-core/internal/executor"
	"github.com/orbit-security/orbit-core/internal/modules"
	"github.com/orbit-security/orbit-core/internal/modules/blackhorn"
	"github.com/orbit-security/orbit-core/internal/planner"
	"github.com/orbit-security/orbit-core/internal/process"
	"github.com/orbit-security/orbit-core/internal/tools"
	"github.com/orbit-security/orbit-core/internal/updater"
)

type Config struct {
	Version     string
	DB          *db.DB
	ToolManager *tools.Manager
	DataDir     string
	Updater     *updater.Verifier // nil = sem verificação de assinatura
}

type Server struct {
	cfg     Config
	reg     *modules.Registry
	runner  *process.Runner
	emitter *SSEEmitter
	exec    *executor.Executor
	plans   *planner.Cache

	// scans em execução: scanID → cancelFunc
	runningMu   sync.Mutex
	running     map[string]context.CancelFunc
	runningKind map[string]string
}

func NewServer(cfg Config) *Server {
	reg := blackhorn.NewRegistry()
	runner := process.NewRunner(cfg.DataDir)
	emitter := NewSSEEmitter()
	exec := &executor.Executor{
		DB:      cfg.DB,
		Runner:  runner,
		Reg:     reg,
		Emitter: emitter,
		DataDir: cfg.DataDir,
	}
	return &Server{
		cfg:         cfg,
		reg:         reg,
		runner:      runner,
		emitter:     emitter,
		exec:        exec,
		plans:       planner.NewCache(64, 10*time.Minute),
		running:     make(map[string]context.CancelFunc),
		runningKind: make(map[string]string),
	}
}

func (s *Server) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(requestIDHeader)
	r.Use(middleware.ClientIPFromRemoteAddr)
	r.Use(securityHeaders)
	r.Use(crashRecovery(s.cfg.DataDir))
	r.Use(middleware.ThrottleBacklog(128, 256, 250*time.Millisecond))
	r.Use(requestLogger)
	r.Use(corsLocal)

	// Health + diagnostics
	r.Get("/health", s.handleHealth)
	r.Get("/crash-log", s.handleCrashLog)
	r.Get("/updates/{target}/{arch}/{current_version}", s.handleUpdateManifest)
	r.Get("/updates/download/{file}", s.handleUpdateDownload)

	// SSE — eventos em tempo real para o Tauri
	r.Get("/events", s.handleSSE)

	// API v1
	r.Route("/api/v1", func(r chi.Router) {
		// Projetos
		r.Get("/projects", s.handleListProjects)
		r.Post("/projects", s.handleCreateProject)
		r.Delete("/projects/{id}", s.handleDeleteProject)

		// Scans
		r.Get("/scans", s.handleListScans)
		r.Post("/scans/analyze", s.handleAnalyzeTarget)
		r.Get("/scans/{id}", s.handleGetScan)
		r.Get("/scans/{id}/jobs", s.handleGetScanJobs)
		r.Get("/scans/{id}/metrics", s.handleGetScanMetrics)
		r.Post("/scans/{id}/start", s.handleStartScan)
		r.Post("/scans/{id}/module-policy/preview", s.handlePreviewScanModulePolicy)
		r.Post("/scans/{id}/cancel", s.handleCancelScan)
		r.Post("/scans/{id}/approve", s.handleApproveScan)
		r.Post("/scans/{id}/pause", s.handlePauseScan)
		r.Post("/scans/{id}/resume", s.handleResumeScan)
		r.Post("/scans/{id}/retry-module", s.handleRetryModule)
		r.Get("/scans/{id}/compare/{other_id}", s.handleCompareScans)
		r.Get("/scans/{id}/assets", s.handleGetAssets)
		r.Get("/scans/{id}/asset-relations", s.handleGetAssetRelations)
		r.Get("/scans/{id}/findings", s.handleGetFindings)
		r.Post("/scans/{id}/report", s.handleGenerateReport)
		r.Get("/scans/{id}/assets/csv", s.handleExportAssetsCSV)
		r.Get("/scans/{id}/reports", s.handleGetReportHistory)
		r.Get("/scans/{id}/audit", s.handleGetScanAuditLog)

		// Findings
		r.Post("/findings/{id}/status", s.handleUpdateFindingStatus)
		r.Post("/findings/{id}/notes", s.handleUpdateFindingNotes)
		r.Post("/findings/{id}/tags", s.handleUpdateFindingTags)
		r.Get("/findings/{id}/evidence", s.handleGetEvidence)
		r.Post("/findings/{id}/export", s.handleExportEvidence)
		r.Post("/findings/{id}/export/github", s.handleExportFindingGitHub)
		r.Post("/findings/{id}/export/jira", s.handleExportFindingJira)

		// Configurações de módulo
		r.Get("/modules/settings-schema", s.handleGetModuleSettingsSchema)
		r.Get("/modules/settings", s.handleGetModuleSettings)
		r.Post("/modules/settings", s.handleSetModuleSettings)
		r.Get("/modules/timeouts", s.handleGetModuleTimeouts)
		r.Post("/modules/timeouts", s.handleSetModuleTimeout)
		r.Post("/modules/timeouts/batch", s.handleReplaceModuleTimeouts)

		// Ferramentas
		r.Get("/tools", s.handleListTools)
		r.Get("/tools/diagnostic", s.handleToolDiagnostic)
		r.Post("/tools/download", s.handleDownloadTools)
		r.Post("/tools/update", s.handleUpdateTools)
		r.Post("/tools/update/{id}", s.handleUpdateTool)
		r.Post("/tools/repair", s.handleRepairTools)

		// DNS Analyzer
		r.Get("/dns/resolvers", s.handleDNSResolvers)
		r.Post("/dns/scan-udp", s.handleDNSScanUDP)
		r.Post("/dns/benchmark", s.handleDNSBenchmark)
		r.Post("/dns/compare-udp-dot", s.handleDNSCompareUDPDoT)
	})

	return r
}

// ─── Helpers ─────────────────────────────────────────────────────

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		slog.Error("write json", "error", err)
	}
}

func writeError(w http.ResponseWriter, status int, msg string) {
	if status >= http.StatusInternalServerError {
		slog.Error("api internal error", "status", status, "error", process.SanitizePreview(msg))
		msg = "internal server error"
	}
	writeJSON(w, status, map[string]string{"error": msg})
}

func (s *Server) beginScanExecution(scanID, kind string) (context.Context, context.CancelFunc, bool) {
	s.runningMu.Lock()
	defer s.runningMu.Unlock()
	if _, exists := s.running[scanID]; exists {
		return nil, nil, false
	}
	ctx, cancel := context.WithCancel(context.Background())
	s.running[scanID] = cancel
	s.runningKind[scanID] = kind
	return ctx, cancel, true
}

func (s *Server) endScanExecution(scanID string) {
	s.runningMu.Lock()
	delete(s.running, scanID)
	delete(s.runningKind, scanID)
	s.runningMu.Unlock()
}

func (s *Server) scanExecutionKind(scanID string) (string, bool) {
	s.runningMu.Lock()
	defer s.runningMu.Unlock()
	if _, running := s.running[scanID]; !running {
		return "", false
	}
	kind := s.runningKind[scanID]
	if kind == "" {
		kind = "scan"
	}
	return kind, true
}

func requestIDHeader(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if requestID := middleware.GetReqID(r.Context()); requestID != "" {
			w.Header().Set(middleware.RequestIDHeader, requestID)
		}
		next.ServeHTTP(w, r)
	})
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'")
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		next.ServeHTTP(w, r)
	})
}

// requestLogger loga apenas requests lentos (>500ms) ou com status >= 500.
// Evita o ruído do middleware.Logger padrão que imprime cada request.
func requestLogger(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// SSE: não loga (stream contínuo)
		if r.URL.Path == "/events" {
			next.ServeHTTP(w, r)
			return
		}
		start := time.Now()
		ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
		next.ServeHTTP(ww, r)
		elapsed := time.Since(start)
		status := ww.Status()
		if status >= 500 || elapsed > 500*time.Millisecond {
			slog.Warn("http request",
				"request_id", middleware.GetReqID(r.Context()),
				"method", r.Method,
				"path", r.URL.Path,
				"status", status,
				"duration_ms", elapsed.Milliseconds(),
			)
		}
	})
}

// crashRecovery captura panics, loga no arquivo crash.log e retorna 500.
func crashRecovery(dataDir string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				if rec := recover(); rec != nil {
					stack := debug.Stack()
					msg := process.SanitizePreview(fmt.Sprintf(
						"[%s] PANIC: %v\n%s\n",
						time.Now().UTC().Format(time.RFC3339),
						rec,
						stack,
					))
					slog.Error("http panic", "path", r.URL.Path, "panic", process.SanitizePreview(fmt.Sprint(rec)))
					if dataDir != "" {
						logPath := filepath.Join(dataDir, "crash.log")
						if f, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600); err == nil {
							_, _ = f.WriteString(msg)
							f.Close()
						}
					}
					writeError(w, http.StatusInternalServerError, "panic recovered")
				}
			}()
			next.ServeHTTP(w, r)
		})
	}
}

func corsLocal(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isAllowedDevOrigin(r.Header.Get("Origin")) {
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func isAllowedDevOrigin(origin string) bool {
	switch origin {
	case "http://localhost:1420", "http://127.0.0.1:1420":
		return true
	default:
		return false
	}
}
