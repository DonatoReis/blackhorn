package metrics

import (
	"fmt"
	"testing"
)

func TestDecisionsAreBounded(t *testing.T) {
	m := New("scan-1")

	total := maxDecisions + 40
	for i := 0; i < total; i++ {
		m.RecordSkipped(fmt.Sprintf("module-%03d", i), "module", "test", 0)
	}

	snapshot := m.Snapshot()
	if len(snapshot.Decisions) != maxDecisions {
		t.Fatalf("decisions length = %d, want %d", len(snapshot.Decisions), maxDecisions)
	}
	if snapshot.Decisions[0].ModuleID != "module-040" {
		t.Fatalf("oldest retained decision = %q, want module-040", snapshot.Decisions[0].ModuleID)
	}
	if snapshot.Decisions[len(snapshot.Decisions)-1].ModuleID != "module-295" {
		t.Fatalf("newest retained decision = %q, want module-295", snapshot.Decisions[len(snapshot.Decisions)-1].ModuleID)
	}
}

func TestSnapshotTracksAvoidedWorkAndConfidence(t *testing.T) {
	m := New("scan-1")
	m.RecordStart("web.httpx", 3)
	m.RecordCompleted("web.httpx", "httpx", 1, 1200, 4)
	m.RecordSkipped("web.nuclei", "nuclei", "disabled by policy", 2)
	m.RecordFailed("web.katana", "katana", "binary not installed", 2, 40)

	snapshot := m.Snapshot()
	if snapshot.ModulesAvoided != 1 {
		t.Fatalf("modules_avoided = %d, want 1", snapshot.ModulesAvoided)
	}
	if snapshot.AvgConfidence <= 0 {
		t.Fatalf("avg_confidence = %d, want positive", snapshot.AvgConfidence)
	}
	if snapshot.Explainability != 1 {
		t.Fatalf("explainability_rate = %f, want 1", snapshot.Explainability)
	}
	for _, decision := range snapshot.Decisions {
		if decision.Confidence <= 0 || decision.Confidence > 100 {
			t.Fatalf("decision confidence out of range: %+v", decision)
		}
		if decision.Reason == "" {
			t.Fatalf("decision missing reason: %+v", decision)
		}
	}
}
