package planner

import (
	"crypto/sha256"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/orbit-security/orbit-core/internal/privacy"
)

const (
	defaultCacheMaxEntries = 64
	defaultCacheTTL        = 10 * time.Minute
)

type Cache struct {
	mu         sync.Mutex
	maxEntries int
	ttl        time.Duration
	entries    map[string]cacheEntry
	lookups    int64
	hits       int64
	misses     int64
	evictions  int64
}

type cacheEntry struct {
	plan     *Plan
	storedAt time.Time
}

type CacheSnapshot struct {
	Entries    int     `json:"entries"`
	MaxEntries int     `json:"max_entries"`
	TTLSeconds int64   `json:"ttl_seconds"`
	Lookups    int64   `json:"lookups"`
	Hits       int64   `json:"hits"`
	Misses     int64   `json:"misses"`
	Evictions  int64   `json:"evictions"`
	HitRate    float64 `json:"hit_rate"`
}

func NewCache(maxEntries int, ttl time.Duration) *Cache {
	if maxEntries <= 0 {
		maxEntries = defaultCacheMaxEntries
	}
	if ttl <= 0 {
		ttl = defaultCacheTTL
	}
	return &Cache{
		maxEntries: maxEntries,
		ttl:        ttl,
		entries:    make(map[string]cacheEntry),
	}
}

func CacheKey(targetType, targetValue, profile string) string {
	parts := []string{
		plannerVersion,
		policyVersion,
		strings.TrimSpace(strings.ToLower(targetType)),
		privacy.Fingerprint("target", targetValue),
		strings.TrimSpace(strings.ToLower(profile)),
	}
	sum := sha256.Sum256([]byte(strings.Join(parts, "|")))
	return fmt.Sprintf("%x", sum[:8])
}

func (c *Cache) Get(scanID, targetType, targetValue, profile string) (*Plan, bool) {
	if c == nil {
		return nil, false
	}
	key := CacheKey(targetType, targetValue, profile)
	now := time.Now()

	c.mu.Lock()
	defer c.mu.Unlock()

	c.lookups++
	entry, ok := c.entries[key]
	if !ok {
		c.misses++
		return nil, false
	}
	age := now.Sub(entry.storedAt)
	if age > c.ttl {
		delete(c.entries, key)
		c.misses++
		c.evictions++
		return nil, false
	}
	c.hits++
	plan := clonePlan(entry.plan)
	plan.ScanID = scanID
	plan.Trace.CacheHit = true
	plan.Trace.CacheAgeMs = age.Milliseconds()
	plan.Trace.DecisionReason = "versioned DAG plan reused from cache; target type, target hash, scan profile and policy version matched"
	return plan, true
}

func (c *Cache) Store(plan *Plan) {
	if c == nil || plan == nil {
		return
	}
	key := CacheKey(plan.TargetType, plan.TargetValue, plan.Profile)
	now := time.Now()

	c.mu.Lock()
	defer c.mu.Unlock()

	if len(c.entries) >= c.maxEntries {
		c.evictOldestLocked()
	}
	cached := clonePlan(plan)
	cached.ScanID = ""
	cached.Trace.CacheHit = false
	cached.Trace.CacheAgeMs = 0
	cached.Trace.CacheKey = key
	c.entries[key] = cacheEntry{plan: cached, storedAt: now}
}

func (c *Cache) Snapshot() CacheSnapshot {
	if c == nil {
		return CacheSnapshot{}
	}
	c.mu.Lock()
	defer c.mu.Unlock()

	lookups := c.lookups
	hits := c.hits
	hitRate := 0.0
	if lookups > 0 {
		hitRate = float64(hits) / float64(lookups)
	}
	return CacheSnapshot{
		Entries:    len(c.entries),
		MaxEntries: c.maxEntries,
		TTLSeconds: int64(c.ttl.Seconds()),
		Lookups:    lookups,
		Hits:       hits,
		Misses:     c.misses,
		Evictions:  c.evictions,
		HitRate:    hitRate,
	}
}

func (c *Cache) evictOldestLocked() {
	var oldestKey string
	var oldestTime time.Time
	for key, entry := range c.entries {
		if oldestKey == "" || entry.storedAt.Before(oldestTime) {
			oldestKey = key
			oldestTime = entry.storedAt
		}
	}
	if oldestKey != "" {
		delete(c.entries, oldestKey)
		c.evictions++
	}
}

func clonePlan(plan *Plan) *Plan {
	if plan == nil {
		return nil
	}
	out := *plan
	out.ModulesBlocked = cloneStringSlice(plan.ModulesBlocked)
	out.Stages = cloneStages(plan.Stages)
	out.Modules = make([]ModuleNode, 0, len(plan.Modules))
	for _, mod := range plan.Modules {
		out.Modules = append(out.Modules, ModuleNode{
			ModuleID:      mod.ModuleID,
			Name:          mod.Name,
			Category:      mod.Category,
			Intensity:     mod.Intensity,
			DependsOn:     cloneStringSlice(mod.DependsOn),
			Preconditions: cloneStringSlice(mod.Preconditions),
			Produces:      cloneStringSlice(mod.Produces),
			Description:   mod.Description,
			InputTypes:    cloneStringSlice(mod.InputTypes),
			OutputTypes:   cloneStringSlice(mod.OutputTypes),
			Gates:         cloneStringSlice(mod.Gates),
		})
	}
	return &out
}

func cloneStages(stages [][]string) [][]string {
	out := make([][]string, 0, len(stages))
	for _, stage := range stages {
		out = append(out, cloneStringSlice(stage))
	}
	return out
}

func cloneStringSlice(values []string) []string {
	if values == nil {
		return nil
	}
	return append([]string{}, values...)
}
