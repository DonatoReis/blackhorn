package metrics

import (
	"sync"
	"sync/atomic"
	"time"
)

const maxDecisions = 256

// ScanMetrics coleta métricas de execução de um scan em tempo real.
type ScanMetrics struct {
	mu sync.RWMutex

	ScanID    string
	StartedAt time.Time

	// Contadores atômicos (leitura sem lock)
	ModulesTotal    atomic.Int64
	ModulesExecuted atomic.Int64
	ModulesSkipped  atomic.Int64
	ModulesFailed   atomic.Int64
	OutputsTotal    atomic.Int64
	AssetsFound     atomic.Int64
	FindingsFound   atomic.Int64

	// Por módulo (requer lock)
	moduleLatencies map[string]int64 // ms
	moduleOutputs   map[string]int64
	moduleStatus    map[string]string

	// Decision log
	decisions []Decision
}

// Decision representa uma decisão de execução/skip de módulo.
type Decision struct {
	Timestamp  time.Time `json:"timestamp"`
	ModuleID   string    `json:"module_id"`
	ModuleName string    `json:"module_name"`
	Action     string    `json:"action"` // "executed" | "skipped" | "failed"
	Reason     string    `json:"reason"`
	Confidence int       `json:"confidence"` // 0-100 heuristic confidence in this decision/outcome
	DurationMs int64     `json:"duration_ms,omitempty"`
	Outputs    int64     `json:"outputs,omitempty"`
	Stage      int       `json:"stage"`
}

// ModuleMetric snapshot de um módulo.
type ModuleMetric struct {
	ModuleID   string `json:"module_id"`
	Status     string `json:"status"`
	DurationMs int64  `json:"duration_ms"`
	Outputs    int64  `json:"outputs"`
}

// Snapshot retorna uma visão completa das métricas atuais.
type Snapshot struct {
	ScanID          string         `json:"scan_id"`
	ElapsedMs       int64          `json:"elapsed_ms"`
	ModulesTotal    int64          `json:"modules_total"`
	ModulesExecuted int64          `json:"modules_executed"`
	ModulesSkipped  int64          `json:"modules_skipped"`
	ModulesFailed   int64          `json:"modules_failed"`
	OutputsTotal    int64          `json:"outputs_total"`
	AssetsFound     int64          `json:"assets_found"`
	FindingsFound   int64          `json:"findings_found"`
	AvgLatencyMs    int64          `json:"avg_latency_ms"`
	SkipRate        float64        `json:"skip_rate"` // 0.0-1.0
	ModulesAvoided  int64          `json:"modules_avoided"`
	AvgConfidence   int64          `json:"avg_confidence"`
	Explainability  float64        `json:"explainability_rate"`
	Modules         []ModuleMetric `json:"modules"`
	Decisions       []Decision     `json:"decisions"`
}

func New(scanID string) *ScanMetrics {
	return &ScanMetrics{
		ScanID:          scanID,
		StartedAt:       time.Now(),
		moduleLatencies: make(map[string]int64),
		moduleOutputs:   make(map[string]int64),
		moduleStatus:    make(map[string]string),
	}
}

func (m *ScanMetrics) RecordStart(moduleID string, total int) {
	m.ModulesTotal.Store(int64(total))
	if moduleID == "" {
		return
	}
	m.mu.Lock()
	m.moduleStatus[moduleID] = "running"
	m.mu.Unlock()
}

func (m *ScanMetrics) RecordCompleted(moduleID, moduleName string, stage int, durationMs, outputs int64) {
	m.ModulesExecuted.Add(1)
	m.OutputsTotal.Add(outputs)
	m.mu.Lock()
	m.moduleLatencies[moduleID] = durationMs
	m.moduleOutputs[moduleID] = outputs
	m.moduleStatus[moduleID] = "completed"
	m.appendDecisionLocked(Decision{
		Timestamp:  time.Now(),
		ModuleID:   moduleID,
		ModuleName: moduleName,
		Action:     "executed",
		Reason:     "preconditions met, binary found",
		Confidence: completedConfidence(outputs),
		DurationMs: durationMs,
		Outputs:    outputs,
		Stage:      stage,
	})
	m.mu.Unlock()
}

func (m *ScanMetrics) RecordSkipped(moduleID, moduleName, reason string, stage int) {
	m.ModulesSkipped.Add(1)
	m.mu.Lock()
	m.moduleStatus[moduleID] = "skipped"
	m.appendDecisionLocked(Decision{
		Timestamp:  time.Now(),
		ModuleID:   moduleID,
		ModuleName: moduleName,
		Action:     "skipped",
		Reason:     reason,
		Confidence: skippedConfidence(reason),
		Stage:      stage,
	})
	m.mu.Unlock()
}

func (m *ScanMetrics) RecordFailed(moduleID, moduleName, reason string, stage int, durationMs int64) {
	m.ModulesFailed.Add(1)
	m.mu.Lock()
	m.moduleLatencies[moduleID] = durationMs
	m.moduleStatus[moduleID] = "failed"
	m.appendDecisionLocked(Decision{
		Timestamp:  time.Now(),
		ModuleID:   moduleID,
		ModuleName: moduleName,
		Action:     "failed",
		Reason:     reason,
		Confidence: failedConfidence(reason),
		DurationMs: durationMs,
		Stage:      stage,
	})
	m.mu.Unlock()
}

func (m *ScanMetrics) RecordAsset()   { m.AssetsFound.Add(1) }
func (m *ScanMetrics) RecordFinding() { m.FindingsFound.Add(1) }

func (m *ScanMetrics) appendDecisionLocked(decision Decision) {
	m.decisions = append(m.decisions, decision)
	if len(m.decisions) <= maxDecisions {
		return
	}
	copy(m.decisions, m.decisions[len(m.decisions)-maxDecisions:])
	m.decisions = m.decisions[:maxDecisions]
}

func (m *ScanMetrics) Snapshot() Snapshot {
	m.mu.RLock()
	defer m.mu.RUnlock()

	total := m.ModulesTotal.Load()
	executed := m.ModulesExecuted.Load()
	skipped := m.ModulesSkipped.Load()
	failed := m.ModulesFailed.Load()

	// média de latência dos módulos executados
	var sumLatency int64
	var countLatency int64
	moduleList := make([]ModuleMetric, 0, len(m.moduleStatus))
	for id, status := range m.moduleStatus {
		lat := m.moduleLatencies[id]
		out := m.moduleOutputs[id]
		if lat > 0 {
			sumLatency += lat
			countLatency++
		}
		moduleList = append(moduleList, ModuleMetric{
			ModuleID:   id,
			Status:     status,
			DurationMs: lat,
			Outputs:    out,
		})
	}

	var avgLat int64
	if countLatency > 0 {
		avgLat = sumLatency / countLatency
	}

	skipRate := 0.0
	if total > 0 {
		skipRate = float64(skipped) / float64(total)
	}

	decisions := make([]Decision, len(m.decisions))
	copy(decisions, m.decisions)
	avgConfidence, explainability := decisionQuality(decisions)

	return Snapshot{
		ScanID:          m.ScanID,
		ElapsedMs:       time.Since(m.StartedAt).Milliseconds(),
		ModulesTotal:    total,
		ModulesExecuted: executed,
		ModulesSkipped:  skipped,
		ModulesFailed:   failed,
		OutputsTotal:    m.OutputsTotal.Load(),
		AssetsFound:     m.AssetsFound.Load(),
		FindingsFound:   m.FindingsFound.Load(),
		AvgLatencyMs:    avgLat,
		SkipRate:        skipRate,
		ModulesAvoided:  skipped,
		AvgConfidence:   avgConfidence,
		Explainability:  explainability,
		Modules:         moduleList,
		Decisions:       decisions,
	}
}

func completedConfidence(outputs int64) int {
	switch {
	case outputs >= 3:
		return 88
	case outputs > 0:
		return 76
	default:
		return 56
	}
}

func skippedConfidence(reason string) int {
	if reason == "" {
		return 45
	}
	return 70
}

func failedConfidence(reason string) int {
	if reason == "" {
		return 25
	}
	return 35
}

func decisionQuality(decisions []Decision) (int64, float64) {
	if len(decisions) == 0 {
		return 0, 0
	}
	var confidenceSum int64
	var explained int64
	for _, decision := range decisions {
		confidenceSum += int64(decision.Confidence)
		if decision.Reason != "" {
			explained++
		}
	}
	return confidenceSum / int64(len(decisions)), float64(explained) / float64(len(decisions))
}
