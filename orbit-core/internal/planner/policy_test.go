package planner

import (
	"testing"

	"github.com/orbit-security/orbit-core/internal/modules"
	"github.com/orbit-security/orbit-core/internal/modules/blackhorn"
)

func TestResolveModulePolicyKeepsAlternativeSubdomainProducer(t *testing.T) {
	reg := modules.NewRegistry()
	plan := Build("scan-1", "domain", "example.com", "standard", reg)

	policy := ResolveModulePolicy(plan, reg, []string{"recon.simplerecon"})

	if !policy.IsUserDisabled("recon.simplerecon") {
		t.Fatal("recon.simplerecon should be disabled by user")
	}
	if _, blocked := policy.BlockFor("web.httpx"); blocked {
		t.Fatal("web.httpx should remain effective because subfinder/openssl can still produce subdomains")
	}
	if !contains(policy.EffectiveModules, "web.httpx") {
		t.Fatal("web.httpx missing from effective modules")
	}
}

func TestResolveModulePolicyBlocksWhenAllSubdomainProducersDisabled(t *testing.T) {
	reg := modules.NewRegistry()
	plan := Build("scan-1", "domain", "example.com", "standard", reg)

	policy := ResolveModulePolicy(plan, reg, []string{
		"recon.simplerecon",
		"recon.subfinder",
		"recon.openssl",
	})

	for _, moduleID := range []string{"recon.dnsx", "scan.naabu", "web.httpx"} {
		block, blocked := policy.BlockFor(moduleID)
		if !blocked {
			t.Fatalf("%s should be dependency-blocked", moduleID)
		}
		if !contains(block.MissingContext, "subdomains") {
			t.Fatalf("%s missing_context = %v, want subdomains", moduleID, block.MissingContext)
		}
	}
}

func TestResolveModulePolicyBlocksWebEndpointConsumers(t *testing.T) {
	reg := modules.NewRegistry()
	plan := Build("scan-1", "domain", "example.com", "standard", reg)

	policy := ResolveModulePolicy(plan, reg, []string{
		"web.httpx",
		"web.paramspider",
		"web.waybackurls",
		"scan.naabu",
	})

	for _, moduleID := range []string{"web.whatweb", "web.katana", "web.nuclei"} {
		block, blocked := policy.BlockFor(moduleID)
		if !blocked {
			t.Fatalf("%s should be dependency-blocked", moduleID)
		}
		if !contains(block.MissingContext, "web_endpoints") {
			t.Fatalf("%s missing_context = %v, want web_endpoints", moduleID, block.MissingContext)
		}
	}
}

func TestResolveModulePolicySeparatesUserAndDependencyReasons(t *testing.T) {
	reg := modules.NewRegistry()
	plan := Build("scan-1", "domain", "example.com", "standard", reg)

	policy := ResolveModulePolicy(plan, reg, []string{
		"web.httpx",
		"web.paramspider",
		"web.waybackurls",
		"scan.naabu",
	})

	if !policy.IsUserDisabled("web.httpx") {
		t.Fatal("web.httpx should be marked as disabled by user")
	}
	if _, blocked := policy.BlockFor("web.httpx"); blocked {
		t.Fatal("directly disabled module should not also be dependency-blocked")
	}
	block, blocked := policy.BlockFor("web.whatweb")
	if !blocked {
		t.Fatal("web.whatweb should be dependency-blocked")
	}
	if block.DisabledReason != "dependency" {
		t.Fatalf("DisabledReason = %q, want dependency", block.DisabledReason)
	}
}

func TestResolveModulePolicyTracksNativeModuleAfterStageReorder(t *testing.T) {
	reg := blackhorn.NewRegistry()
	modulesInPlan := []ModuleNode{
		{ModuleID: "recon.subfinder"},
		{ModuleID: "web.httpx"},
		{ModuleID: "bh.corsaudit"},
	}

	blockedPlan := &Plan{
		TargetType:  "domain",
		TargetValue: "example.com",
		Modules:     modulesInPlan,
		Stages: [][]string{
			{"bh.corsaudit"},
			{"recon.subfinder"},
			{"web.httpx"},
		},
	}
	blocked := ResolveModulePolicy(blockedPlan, reg, nil)
	block, ok := blocked.BlockFor("bh.corsaudit")
	if !ok || !contains(block.MissingContext, string(modules.KeyWebEndpoints)) {
		t.Fatalf("bh.corsaudit should be blocked without web endpoints: %+v", block)
	}

	runnablePlan := &Plan{
		TargetType:  "domain",
		TargetValue: "example.com",
		Modules:     modulesInPlan,
		Stages: [][]string{
			{"recon.subfinder"},
			{"web.httpx"},
			{"bh.corsaudit"},
		},
	}
	runnable := ResolveModulePolicy(runnablePlan, reg, nil)
	if _, ok := runnable.BlockFor("bh.corsaudit"); ok {
		t.Fatal("bh.corsaudit should be effective after web.httpx produces endpoints")
	}
	if !contains(runnable.EffectiveModules, "bh.corsaudit") {
		t.Fatal("bh.corsaudit missing from effective modules")
	}
}
