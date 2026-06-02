package confidence

import "testing"

func TestFindingScore_Confirmed(t *testing.T) {
	// "confirmed" deve ter score base alto independente de severity
	score := FindingScore("medium", "confirmed", false, 0)
	if score < 85 {
		t.Errorf("FindingScore(confirmed, medium) = %d, want >= 85", score)
	}
}

func TestFindingScore_ConfirmedWithEvidence(t *testing.T) {
	score := FindingScore("high", "confirmed", true, 0)
	if score < 95 {
		t.Errorf("FindingScore(confirmed+evidence) = %d, want >= 95", score)
	}
}

func TestFindingScore_Info(t *testing.T) {
	// severity=info deve ter score baixo
	score := FindingScore("info", "low", false, 0)
	if score > 20 {
		t.Errorf("FindingScore(info, low) = %d, want <= 20", score)
	}
}

func TestFindingScore_CriticalCVE(t *testing.T) {
	// CVSS >= 9 + critical + confirmed = 100 ou próximo
	score := FindingScore("critical", "confirmed", true, 9.8)
	if score < 100 {
		t.Logf("FindingScore(critical, confirmed, evidence, cvss=9.8) = %d (capped at 100)", score)
	}
	if score < 95 {
		t.Errorf("score = %d, want >= 95 for critical confirmed with CVSS 9.8", score)
	}
}

func TestFindingScore_LowConfidence(t *testing.T) {
	score := FindingScore("medium", "low", false, 0)
	if score >= 50 {
		t.Errorf("FindingScore(medium, low) = %d, want < 50", score)
	}
}

func TestLabel_Confirmed(t *testing.T) {
	if Label(90) != "CONFIRMED" {
		t.Errorf("Label(90) = %q, want CONFIRMED", Label(90))
	}
	if Label(85) != "CONFIRMED" {
		t.Errorf("Label(85) = %q, want CONFIRMED", Label(85))
	}
}

func TestLabel_Gradients(t *testing.T) {
	cases := []struct {
		score int
		want  string
	}{
		{95, "CONFIRMED"},
		{85, "CONFIRMED"},
		{75, "HIGH"},
		{70, "HIGH"},
		{60, "MEDIUM"},
		{45, "MEDIUM"},
		{30, "LOW"},
		{20, "LOW"},
		{10, "VERY_LOW"},
		{0, "VERY_LOW"},
	}
	for _, c := range cases {
		got := Label(c.score)
		if got != c.want {
			t.Errorf("Label(%d) = %q, want %q", c.score, got, c.want)
		}
	}
}

func TestAssetScore_CertificateHigh(t *testing.T) {
	// Certificado com fonte ativa deve ter score alto
	src := []Source{{ModuleID: "recon.openssl", Passive: false}}
	score := AssetScore("certificate", "acme.com", src)
	if score < 80 {
		t.Errorf("certificate asset score = %d, want >= 80", score)
	}
}

func TestAssetScore_NoSources(t *testing.T) {
	score := AssetScore("subdomain", "api.acme.com", nil)
	if score != 10 {
		t.Errorf("AssetScore(no sources) = %d, want 10", score)
	}
}

func TestAssetScore_MultipleActiveSources(t *testing.T) {
	// Múltiplas fontes ativas = alta confiança
	sources := []Source{
		{ModuleID: "recon.subfinder", Passive: true},
		{ModuleID: "recon.dnsx", Passive: false},
		{ModuleID: "web.httpx", Passive: false},
	}
	score := AssetScore("subdomain", "api.acme.com", sources)
	// subdomain(40) + passive(5) + active(24) + flat(15) = 84
	if score < 80 {
		t.Errorf("multi-source subdomain score = %d, want >= 80", score)
	}
}
