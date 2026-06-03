package planner

import (
	"strings"
	"testing"
	"time"

	"github.com/orbit-security/orbit-core/internal/modules"
)

func TestCacheReturnsCloneWithFreshScanID(t *testing.T) {
	cache := NewCache(4, time.Minute)
	plan := Build("scan-original", "domain", "example.com", "standard", modules.NewRegistry())
	cache.Store(plan)

	cached, ok := cache.Get("scan-next", "domain", "example.com", "standard")
	if !ok {
		t.Fatal("expected cache hit")
	}
	if cached.ScanID != "scan-next" {
		t.Fatalf("cached scan id = %q, want scan-next", cached.ScanID)
	}
	if cached.Trace.CacheHit != true {
		t.Fatal("cached plan should mark trace cache hit")
	}
	if cached.Trace.DecisionReason == plan.Trace.DecisionReason {
		t.Fatalf("cache hit should explain reuse, got %q", cached.Trace.DecisionReason)
	}
	cached.ToJSON()
	if cached.Trace.PlanHash != plan.Trace.PlanHash {
		t.Fatalf("cache clone hash changed after serialization: %q != %q", cached.Trace.PlanHash, plan.Trace.PlanHash)
	}
	cached.Stages[0][0] = "mutated"
	again, ok := cache.Get("scan-third", "domain", "example.com", "standard")
	if !ok {
		t.Fatal("expected second cache hit")
	}
	if again.Stages[0][0] == "mutated" {
		t.Fatal("cached plan clone mutation leaked into cache")
	}
}

func TestCacheKeyIsStableAndRedacted(t *testing.T) {
	first := CacheKey("domain", " HTTPS://Example.COM ", "standard")
	second := CacheKey("domain", "https://example.com", "standard")
	if first != second {
		t.Fatalf("cache key should be stable across trim/case changes: %q != %q", first, second)
	}
	if strings.Contains(first, "example") {
		t.Fatalf("cache key leaked raw target: %q", first)
	}
}

func TestCacheExpiresEntries(t *testing.T) {
	cache := NewCache(4, time.Nanosecond)
	cache.Store(Build("scan-1", "domain", "example.com", "standard", modules.NewRegistry()))
	time.Sleep(time.Millisecond)

	if _, ok := cache.Get("scan-2", "domain", "example.com", "standard"); ok {
		t.Fatal("expected expired cache miss")
	}
	snap := cache.Snapshot()
	if snap.Misses != 1 || snap.Evictions != 1 {
		t.Fatalf("cache stats after expiry = %+v", snap)
	}
}

func TestCacheEvictsOldestEntry(t *testing.T) {
	cache := NewCache(1, time.Minute)
	cache.Store(Build("scan-1", "domain", "one.example", "standard", modules.NewRegistry()))
	cache.Store(Build("scan-2", "domain", "two.example", "standard", modules.NewRegistry()))

	if _, ok := cache.Get("scan-3", "domain", "one.example", "standard"); ok {
		t.Fatal("oldest entry should have been evicted")
	}
	if _, ok := cache.Get("scan-4", "domain", "two.example", "standard"); !ok {
		t.Fatal("newest entry should remain cached")
	}
	snap := cache.Snapshot()
	if snap.Evictions != 1 || snap.Hits != 1 || snap.Misses != 1 {
		t.Fatalf("cache stats after eviction = %+v", snap)
	}
}
