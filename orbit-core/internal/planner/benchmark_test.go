package planner

import (
	"testing"
	"time"

	"github.com/orbit-security/orbit-core/internal/modules"
)

func BenchmarkBuildPlan(b *testing.B) {
	reg := modules.NewRegistry()
	for i := 0; i < b.N; i++ {
		plan := Build("scan-bench", "domain", "example.com", "standard", reg)
		if plan.Trace.PlanHash == "" {
			b.Fatal("plan hash was not populated")
		}
	}
}

func BenchmarkPlanCacheHit(b *testing.B) {
	reg := modules.NewRegistry()
	cache := NewCache(64, time.Minute)
	cache.Store(Build("scan-bench", "domain", "example.com", "standard", reg))

	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		plan, ok := cache.Get("scan-bench-next", "domain", "example.com", "standard")
		if !ok || !plan.Trace.CacheHit {
			b.Fatal("expected cache hit")
		}
	}
}
