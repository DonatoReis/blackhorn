package quality

import (
	"runtime"
	"sort"
	"testing"
	"time"

	"github.com/orbit-security/orbit-core/internal/modules"
	"github.com/orbit-security/orbit-core/internal/planner"
)

const (
	plannerP95Budget   = 20 * time.Millisecond
	plannerP99Budget   = 40 * time.Millisecond
	plannerAllocBudget = 6000
)

func TestPlannerQualityLatencyMemoryAndRecall(t *testing.T) {
	reg := modules.NewRegistry()
	scenarios := []struct {
		name       string
		targetType string
		profile    string
		expected   []string
		minRecall  float64
	}{
		{
			name:       "domain standard full pipeline",
			targetType: "domain",
			profile:    "standard",
			expected: []string{
				"recon.subfinder", "recon.dnsx", "web.httpx", "web.katana",
				"web.httpx_validate", "web.nuclei", "web.dalfox", "web.wpscan",
			},
			minRecall: 1.0,
		},
		{
			name:       "url safe active keeps validation path",
			targetType: "url",
			profile:    "safe_active",
			expected: []string{
				"recon.dig", "web.httpx", "web.whatweb", "web.sensitive",
				"web.graphql", "web.httpx_validate", "web.openredirect",
			},
			minRecall: 1.0,
		},
		{
			name:       "repository standard keeps secret scanners",
			targetType: "repository",
			profile:    "standard",
			expected:   []string{"secret.trufflehog", "secret.gitleaks"},
			minRecall:  1.0,
		},
	}

	for _, scenario := range scenarios {
		t.Run("recall "+scenario.name, func(t *testing.T) {
			plan := planner.Build("scan-quality", scenario.targetType, "example.com", scenario.profile, reg)
			moduleIDs := map[string]bool{}
			for _, mod := range plan.Modules {
				moduleIDs[mod.ModuleID] = true
			}
			var hits int
			for _, expected := range scenario.expected {
				if moduleIDs[expected] {
					hits++
				}
			}
			recall := float64(hits) / float64(len(scenario.expected))
			if recall < scenario.minRecall {
				t.Fatalf("planner recall %.2f below %.2f for %s; got modules=%v", recall, scenario.minRecall, scenario.name, mapKeys(moduleIDs))
			}
			if plan.Trace.DecisionReason == "" || plan.Trace.Confidence <= 0 || plan.Trace.PlanHash == "" {
				t.Fatalf("planner trace should explain decision: %+v", plan.Trace)
			}
		})
	}

	for i := 0; i < 20; i++ {
		_ = planner.Build("scan-warmup", "domain", "example.com", "standard", reg)
	}

	durations := make([]time.Duration, 400)
	for i := range durations {
		start := time.Now()
		plan := planner.Build("scan-quality", "domain", "example.com", "standard", reg)
		if plan.Trace.PlanHash == "" {
			t.Fatal("plan hash should be populated")
		}
		durations[i] = time.Since(start)
	}
	sort.Slice(durations, func(i, j int) bool { return durations[i] < durations[j] })
	p95 := percentile(durations, 0.95)
	p99 := percentile(durations, 0.99)
	if p95 > plannerP95Budget || p99 > plannerP99Budget {
		t.Fatalf("planner latency over budget: p95=%s budget=%s p99=%s budget=%s", p95, plannerP95Budget, p99, plannerP99Budget)
	}

	allocs := testing.AllocsPerRun(100, func() {
		_ = planner.Build("scan-quality", "domain", "example.com", "standard", reg)
	})
	if allocs > plannerAllocBudget {
		t.Fatalf("planner allocations %.0f over budget %d", allocs, plannerAllocBudget)
	}

	runtime.GC()
	var before runtime.MemStats
	runtime.ReadMemStats(&before)
	for i := 0; i < 1000; i++ {
		_ = planner.Build("scan-quality", "domain", "example.com", "standard", reg)
	}
	runtime.GC()
	var after runtime.MemStats
	runtime.ReadMemStats(&after)
	t.Logf("planner quality: p95=%s p99=%s allocs/run=%.0f heap_after=%d heap_before=%d", p95, p99, allocs, after.HeapAlloc, before.HeapAlloc)
}

func percentile(values []time.Duration, q float64) time.Duration {
	if len(values) == 0 {
		return 0
	}
	idx := int(float64(len(values)-1) * q)
	return values[idx]
}

func mapKeys(values map[string]bool) []string {
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}
