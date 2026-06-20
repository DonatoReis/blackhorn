package planner

import (
	"strings"
	"testing"

	"github.com/orbit-security/orbit-core/internal/modules"
	"github.com/orbit-security/orbit-core/internal/modules/blackhorn"
)

func TestBuildPlacesWaybackAndParamSpiderInVisualStageTwo(t *testing.T) {
	plan := Build("scan-1", "domain", "example.com", "standard", modules.NewRegistry())

	for _, moduleID := range []string{"web.waybackurls", "web.paramspider"} {
		if got := stageIndex(plan, moduleID); got != 1 {
			t.Fatalf("%s stage = %d, want 1", moduleID, got)
		}
	}
}

func TestBuildIncludesPassiveHTTPModulesForDomain(t *testing.T) {
	plan := Build("scan-1", "domain", "example.com", "standard", modules.NewRegistry())
	want := []string{
		"recon.takeover",
		"web.sensitive",
		"web.graphql",
		"web.ssti",
		"web.openredirect",
		"web.verbtamper",
		"web.jwtaudit",
	}

	for _, moduleID := range want {
		if stageIndex(plan, moduleID) < 0 {
			t.Fatalf("%s missing from domain plan", moduleID)
		}
	}
}

func TestBuildIncludesNativeModulesWithGeneratedStagesAndMetadata(t *testing.T) {
	plan := Build("scan-native", "domain", "example.com", "standard", blackhorn.NewRegistry())

	tests := map[string]int{
		"bh.emailspoof": 0,
		"bh.certs":      1,
		"bh.vulnscan":   4,
	}
	for moduleID, wantStage := range tests {
		if got := stageIndex(plan, moduleID); got != wantStage {
			t.Fatalf("%s stage = %d, want %d", moduleID, got, wantStage)
		}
	}

	for _, node := range plan.Modules {
		if node.ModuleID != "bh.certs" {
			continue
		}
		if node.Description == "" || len(node.InputTypes) == 0 || len(node.OutputTypes) == 0 {
			t.Fatalf("native metadata missing: %+v", node)
		}
		return
	}
	t.Fatal("bh.certs missing from plan")
}

func TestBuildPopulatesTraceMetadata(t *testing.T) {
	plan := Build("scan-1", "domain", "example.com", "standard", modules.NewRegistry())
	again := Build("scan-2", "domain", "example.com", "standard", modules.NewRegistry())

	if plan.Trace.PlannerVersion != plannerVersion {
		t.Fatalf("planner version = %q, want %q", plan.Trace.PlannerVersion, plannerVersion)
	}
	if plan.Trace.PolicyVersion != policyVersion {
		t.Fatalf("policy version = %q, want %q", plan.Trace.PolicyVersion, policyVersion)
	}
	if plan.Trace.PlanHash == "" {
		t.Fatal("plan hash should be populated")
	}
	if len(plan.Trace.TargetHash) != 16 {
		t.Fatalf("target hash length = %d, want 16", len(plan.Trace.TargetHash))
	}
	if strings.Contains(plan.Trace.PlanHash, "example") || strings.Contains(plan.Trace.TargetHash, "example") {
		t.Fatalf("trace hashes leaked raw target: %+v", plan.Trace)
	}
	if plan.Trace.PlanHash != again.Trace.PlanHash {
		t.Fatalf("plan hash should be stable for equivalent plans: %q != %q", plan.Trace.PlanHash, again.Trace.PlanHash)
	}
	if plan.Trace.Confidence <= 0 || plan.Trace.Confidence > 100 {
		t.Fatalf("confidence = %d, want 1..100", plan.Trace.Confidence)
	}
	if plan.Trace.DecisionReason == "" {
		t.Fatal("decision reason should be populated")
	}
}

func TestFromJSONBackfillsTraceMetadata(t *testing.T) {
	plan, err := FromJSON(`{
		"scan_id":"scan-1",
		"target_type":"domain",
		"target_value":"example.com",
		"profile":"standard",
		"modules":[{"module_id":"a"}],
		"stages":[["a"]],
		"modules_blocked":["sqlmap"],
		"estimated_duration_mins":3,
		"requires_approval":false
	}`)
	if err != nil {
		t.Fatalf("FromJSON legacy plan: %v", err)
	}
	if plan.Trace.PlanHash == "" {
		t.Fatal("legacy plan hash should be backfilled")
	}
	if plan.Trace.DecisionReason != "legacy plan metadata backfilled from persisted DAG" {
		t.Fatalf("decision reason = %q", plan.Trace.DecisionReason)
	}
}

func TestApplyStageOrderValidatesExactModuleSet(t *testing.T) {
	plan := &Plan{
		Modules: []ModuleNode{{ModuleID: "a"}, {ModuleID: "b"}},
		Stages:  [][]string{{"a"}, {"b"}},
	}

	if err := ApplyStageOrder(plan, [][]string{{"b"}, {"a"}}); err != nil {
		t.Fatalf("ApplyStageOrder valid override: %v", err)
	}
	if got := plan.Stages[0][0]; got != "b" {
		t.Fatalf("first module = %q, want b", got)
	}
	if err := ApplyStageOrder(plan, [][]string{{"a"}}); err == nil {
		t.Fatal("ApplyStageOrder should reject missing modules")
	}
	if err := ApplyStageOrder(plan, [][]string{{"a"}, {"a"}}); err == nil {
		t.Fatal("ApplyStageOrder should reject duplicate modules")
	}
}

func TestApplyStageOrderUpdatesTraceHash(t *testing.T) {
	plan := &Plan{
		ScanID:      "scan-1",
		TargetType:  "domain",
		TargetValue: "example.com",
		Profile:     "standard",
		Modules:     []ModuleNode{{ModuleID: "a"}, {ModuleID: "b"}},
		Stages:      [][]string{{"a"}, {"b"}},
	}
	plan.ensureTrace()
	initialHash := plan.Trace.PlanHash

	if err := ApplyStageOrder(plan, [][]string{{"b"}, {"a"}}); err != nil {
		t.Fatalf("ApplyStageOrder valid override: %v", err)
	}
	if plan.Trace.PlanHash == "" || plan.Trace.PlanHash == initialHash {
		t.Fatalf("plan hash should change after stage override: before=%q after=%q", initialHash, plan.Trace.PlanHash)
	}
	if !strings.Contains(plan.Trace.DecisionReason, "override") {
		t.Fatalf("decision reason should mention override: %q", plan.Trace.DecisionReason)
	}
}

func stageIndex(plan *Plan, moduleID string) int {
	for i, stage := range plan.Stages {
		for _, id := range stage {
			if id == moduleID {
				return i
			}
		}
	}
	return -1
}
