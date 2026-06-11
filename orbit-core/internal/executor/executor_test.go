package executor

import (
	"context"
	"encoding/json"
	"reflect"
	"testing"
	"time"

	"github.com/orbit-security/orbit-core/internal/db"
	"github.com/orbit-security/orbit-core/internal/modules"
	"github.com/orbit-security/orbit-core/internal/process"
)

type noopEmitter struct{}

func (noopEmitter) Emit(string, any) {}

type retryAuditModule struct{}

func (retryAuditModule) ID() string                          { return "test.retry_audit" }
func (retryAuditModule) Name() string                        { return "Retry Audit" }
func (retryAuditModule) BinaryName() string                  { return "" }
func (retryAuditModule) Preconditions() []modules.ContextKey { return nil }
func (retryAuditModule) Produces() []modules.ContextKey      { return nil }
func (retryAuditModule) Intensity() modules.Intensity        { return modules.IntensityPassive }
func (retryAuditModule) BuildCommand(*modules.ScanContext) (*modules.Command, error) {
	return &modules.Command{Binary: ""}, nil
}
func (retryAuditModule) ParseLine(string) (*modules.Output, error) { return nil, nil }
func (retryAuditModule) OnComplete(*modules.ScanContext, []modules.Output) []modules.Output {
	return nil
}

func TestDirectURLSeedsWebModules(t *testing.T) {
	scan := &db.Scan{ID: "scan-1", Profile: "standard"}
	target := &db.Target{
		RawInput:        "https://app.example.com/login",
		Type:            "url",
		NormalizedValue: "https://app.example.com/login",
	}

	ctx := buildScanContext(scan, target, "/tmp/orbit")

	if !reflect.DeepEqual(ctx.WebEndpoints, []string{"https://app.example.com/login"}) {
		t.Fatalf("web endpoints = %#v", ctx.WebEndpoints)
	}
	if !preconditionsMet(&modules.HttpxModule{}, ctx) {
		t.Fatal("httpx preconditions should pass for a direct URL target")
	}
	if !preconditionsMet(&modules.NucleiModule{}, ctx) {
		t.Fatal("nuclei preconditions should pass for a direct URL target")
	}
	if got := buildStdin(&modules.HttpxModule{}, ctx); !reflect.DeepEqual(got, []string{"https://app.example.com/login"}) {
		t.Fatalf("httpx stdin = %#v", got)
	}
	if got := buildStdin(&modules.KatanaModule{}, ctx); !reflect.DeepEqual(got, []string{"https://app.example.com"}) {
		t.Fatalf("katana stdin = %#v", got)
	}

	ctx.WebEndpoints = nil
	seedDirectTarget(ctx)
	if got := buildStdin(&modules.KatanaModule{}, ctx); !reflect.DeepEqual(got, []string{"https://app.example.com"}) {
		t.Fatalf("katana stdin after refresh seed = %#v", got)
	}
}

func TestRetryModuleWritesAuditLog(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	project, err := database.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := database.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	scan, err := database.CreateScan(ctx, target.ID, "standard", "{}")
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}

	registry := modules.NewRegistry()
	registry.Register(retryAuditModule{})
	exec := &Executor{
		DB:      database,
		Runner:  process.NewRunner(t.TempDir()),
		Reg:     registry,
		Emitter: noopEmitter{},
		DataDir: t.TempDir(),
	}

	if err := exec.RetryModule(ctx, scan, "test.retry_audit"); err != nil {
		t.Fatalf("RetryModule: %v", err)
	}

	events, err := database.GetAuditLog(ctx, scan.ID, 20)
	if err != nil {
		t.Fatalf("GetAuditLog: %v", err)
	}
	if len(events) != 2 {
		t.Fatalf("audit events = %d, want 2: %+v", len(events), events)
	}
	if got := events[0]["action"]; got != "scan.module_retry_started" {
		t.Fatalf("first audit action = %v", got)
	}
	if got := events[1]["action"]; got != "scan.module_retry_completed" {
		t.Fatalf("second audit action = %v", got)
	}
	for _, event := range events {
		detailsRaw, ok := event["details"].(string)
		if !ok {
			t.Fatalf("details should be string: %+v", event)
		}
		var details map[string]string
		if err := json.Unmarshal([]byte(detailsRaw), &details); err != nil {
			t.Fatalf("decode audit details %q: %v", detailsRaw, err)
		}
		if details["module_id"] != "test.retry_audit" {
			t.Fatalf("module_id in details = %q", details["module_id"])
		}
		if details["module_name"] != "Retry Audit" {
			t.Fatalf("module_name in details = %q", details["module_name"])
		}
		if details["error"] != "" {
			t.Fatalf("successful retry audit leaked error: %+v", details)
		}
	}
}

func TestOutputPreviewEventLimiterThrottlesBurst(t *testing.T) {
	limiter := outputPreviewEventLimiter{}
	now := time.Unix(1_700_000_000, 0)
	if !limiter.shouldEmit(now) {
		t.Fatal("first output preview should emit")
	}
	for i := 0; i < maxSuppressedOutputPreviewEvents; i++ {
		if limiter.shouldEmit(now.Add(10 * time.Millisecond)) {
			t.Fatalf("preview %d emitted before interval/max suppression threshold", i)
		}
	}
	if !limiter.shouldEmit(now.Add(20 * time.Millisecond)) {
		t.Fatal("preview should emit after suppression threshold")
	}
}

func TestOutputPreviewEventLimiterAllowsInterval(t *testing.T) {
	limiter := outputPreviewEventLimiter{}
	now := time.Unix(1_700_000_000, 0)
	if !limiter.shouldEmit(now) {
		t.Fatal("first output preview should emit")
	}
	if limiter.shouldEmit(now.Add(minOutputPreviewEventInterval / 2)) {
		t.Fatal("preview emitted before interval elapsed")
	}
	if !limiter.shouldEmit(now.Add(minOutputPreviewEventInterval)) {
		t.Fatal("preview should emit once interval elapses")
	}
}

func TestStageConcurrencyLimitBoundsFanout(t *testing.T) {
	cases := []struct {
		modules int
		want    int
	}{
		{0, 1},
		{1, 1},
		{2, 2},
		{maxConcurrentStageModules, maxConcurrentStageModules},
		{maxConcurrentStageModules + 10, maxConcurrentStageModules},
	}
	for _, tc := range cases {
		if got := stageConcurrencyLimit(tc.modules); got != tc.want {
			t.Fatalf("stageConcurrencyLimit(%d) = %d, want %d", tc.modules, got, tc.want)
		}
	}
}

func TestAcquireStageSlotHonorsCanceledContext(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	slots := make(chan struct{}, 1)
	if !acquireStageSlot(ctx, slots) {
		t.Fatal("first slot should be acquired")
	}
	cancel()
	if acquireStageSlot(ctx, slots) {
		t.Fatal("canceled context should prevent waiting for another slot")
	}
}

func TestDirectSubdomainSeedsActiveModules(t *testing.T) {
	scan := &db.Scan{ID: "scan-1", Profile: "standard"}
	target := &db.Target{
		RawInput:        "api.example.com",
		Type:            "subdomain",
		NormalizedValue: "api.example.com",
	}

	ctx := buildScanContext(scan, target, "/tmp/orbit")

	if !reflect.DeepEqual(ctx.Subdomains, []string{"api.example.com"}) {
		t.Fatalf("subdomains = %#v", ctx.Subdomains)
	}
	if !preconditionsMet(&modules.HttpxModule{}, ctx) {
		t.Fatal("httpx preconditions should pass for a direct subdomain target")
	}
	if got := buildStdin(&modules.HttpxModule{}, ctx); !reflect.DeepEqual(got, []string{"api.example.com"}) {
		t.Fatalf("httpx stdin = %#v", got)
	}
}

func TestExtractRootDomainSubdomain(t *testing.T) {
	// Bug anterior: subdomain target usava o valor inteiro como RootDomain,
	// fazendo subfinder rodar com -d api.acme.com em vez de -d acme.com.
	cases := []struct {
		value    string
		typ      string
		expected string
	}{
		{"api.acme.com", "subdomain", "acme.com"},
		{"deep.api.acme.com", "subdomain", "acme.com"},
		{"acme.com", "subdomain", "acme.com"},
		{"tetraquimicametal.com.br", "subdomain", "tetraquimicametal.com.br"},
		{"www.tetraquimicametal.com.br", "subdomain", "tetraquimicametal.com.br"},
		{"acme.com", "domain", "acme.com"},
		{"https://app.acme.com/login", "url", "app.acme.com"},
		{"https://app.acme.com:8443/path", "url", "app.acme.com"},
		{"1.2.3.4", "ip", "1.2.3.4"},
	}
	for _, c := range cases {
		got := extractRootDomain(c.value, c.typ)
		if got != c.expected {
			t.Errorf("extractRootDomain(%q, %q) = %q, want %q", c.value, c.typ, got, c.expected)
		}
	}
}

func TestSubdomainTargetUsesApexForSubfinder(t *testing.T) {
	scan := &db.Scan{ID: "scan-1", Profile: "standard"}
	target := &db.Target{
		RawInput:        "api.example.com",
		Type:            "subdomain",
		NormalizedValue: "api.example.com",
	}

	ctx := buildScanContext(scan, target, "/tmp/orbit")

	// RootDomain deve ser o apex — subfinder/dig usam isso
	if ctx.RootDomain != "example.com" {
		t.Fatalf("RootDomain = %q, want %q", ctx.RootDomain, "example.com")
	}
	// TargetValue deve ser o subdomain específico
	if ctx.TargetValue != "api.example.com" {
		t.Fatalf("TargetValue = %q, want %q", ctx.TargetValue, "api.example.com")
	}
}

func TestDirectIPSeedsActiveModules(t *testing.T) {
	scan := &db.Scan{ID: "scan-1", Profile: "standard"}
	target := &db.Target{
		RawInput:        "203.0.113.10",
		Type:            "ip",
		NormalizedValue: "203.0.113.10",
	}

	ctx := buildScanContext(scan, target, "/tmp/orbit")

	if !reflect.DeepEqual(ctx.IPs, []string{"203.0.113.10"}) {
		t.Fatalf("ips = %#v", ctx.IPs)
	}
	if !preconditionsMet(&modules.NaabuModule{}, ctx) {
		t.Fatal("naabu preconditions should pass for a direct IP target")
	}
	if got := buildStdin(&modules.NaabuModule{}, ctx); !reflect.DeepEqual(got, []string{"203.0.113.10"}) {
		t.Fatalf("naabu stdin = %#v", got)
	}
}
