package planner

import (
	"testing"

	"github.com/orbit-security/orbit-core/internal/modules"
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
