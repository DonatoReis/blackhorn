package risk

import (
	"strings"
	"testing"
)

func TestScoreExplainsRiskDecision(t *testing.T) {
	result := Score(ScoreInput{
		Severity:     "critical",
		CveIDs:       []string{"CVE-2026-0001"},
		Confidence:   "confirmed",
		AssetValue:   "admin-api.example.com",
		AssetType:    "host",
		IsEdgeFacing: true,
	})

	if result.Total <= 0 {
		t.Fatalf("score total = %v, want positive", result.Total)
	}
	if result.Explanation == "" {
		t.Fatal("score explanation should be populated")
	}
	for _, token := range []string{"Severity critical", "CVE", "Edge-facing", "Final score"} {
		if !strings.Contains(result.Explanation, token) {
			t.Fatalf("score explanation %q missing %q", result.Explanation, token)
		}
	}
	if len(result.Factors) != 5 {
		t.Fatalf("factors len = %d, want 5", len(result.Factors))
	}
	for _, factor := range result.Factors {
		if factor.Name == "" || factor.Explanation == "" || factor.Impact == "" {
			t.Fatalf("factor should be self-explanatory: %+v", factor)
		}
	}
}

func TestScoreExplainsInfoAsNonActionable(t *testing.T) {
	result := Score(ScoreInput{Severity: "info", Confidence: "low"})
	if result.Total != 0 || result.Band != "info" {
		t.Fatalf("info score = %+v, want zero info", result)
	}
	if !strings.Contains(result.Explanation, "informational") {
		t.Fatalf("info explanation = %q, want informational reason", result.Explanation)
	}
	if len(result.Factors) == 0 {
		t.Fatal("info score should include at least one explanatory factor")
	}
}
