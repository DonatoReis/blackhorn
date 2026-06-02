package risk

import (
	"strings"
)

// Score calcula o risk score de um finding.
type ScoreInput struct {
	Severity    string
	CveIDs      []string
	Confidence  string
	AssetValue  string
	AssetType   string
	IsEdgeFacing bool
}

type ScoreResult struct {
	Total      float64
	Band       string
	CvssBase   float64
	EpssF      float64
	AssetCrit  float64
	ExposureF  float64
	ConfDiv    float64
}

// Score calcula o risk score (0–10).
func Score(input ScoreInput) ScoreResult {
	cvss := severityToCVSS(input.Severity)

	// EPSS: usa heurística se não há lookup disponível
	epssF := epssHeuristic(input.CveIDs, input.Severity)

	// Criticidade do asset
	assetCrit := assetCriticality(input.AssetValue, input.AssetType)

	// Exposição: edge assets têm peso 2x
	exposureF := 1.0
	if input.IsEdgeFacing {
		exposureF = 2.0
	}

	// Confiança: reduz score para findings de baixa confiança
	confDiv := 1.0
	switch strings.ToLower(input.Confidence) {
	case "medium":
		confDiv = 1.3
	case "low":
		confDiv = 1.8
	}

	total := (cvss * epssF * assetCrit * exposureF) / confDiv
	if total > 10.0 {
		total = 10.0
	}
	if total < 0 {
		total = 0
	}

	return ScoreResult{
		Total:     round2(total),
		Band:      band(total),
		CvssBase:  cvss,
		EpssF:     epssF,
		AssetCrit: assetCrit,
		ExposureF: exposureF,
		ConfDiv:   confDiv,
	}
}

func severityToCVSS(severity string) float64 {
	switch strings.ToLower(severity) {
	case "critical":
		return 9.0
	case "high":
		return 7.5
	case "medium":
		return 5.0
	case "low":
		return 2.5
	default:
		return 0.5
	}
}

func epssHeuristic(cveIDs []string, severity string) float64 {
	if len(cveIDs) > 0 {
		// CVE presente: assume EPSS médio-alto
		switch strings.ToLower(severity) {
		case "critical":
			return 0.7
		case "high":
			return 0.5
		default:
			return 0.3
		}
	}
	// Sem CVE: baseado apenas na severidade
	switch strings.ToLower(severity) {
	case "critical":
		return 0.5
	case "high":
		return 0.35
	default:
		return 0.2
	}
}

func assetCriticality(value, assetType string) float64 {
	v := strings.ToLower(value)
	highCrit := []string{"login", "auth", "admin", "pay", "payment", "checkout", "account", "oauth", "sso", "api/v"}
	medCrit := []string{"app", "portal", "dashboard", "api", "internal", "staging", "dev", "beta"}

	for _, k := range highCrit {
		if strings.Contains(v, k) {
			return 3.0
		}
	}
	for _, k := range medCrit {
		if strings.Contains(v, k) {
			return 2.0
		}
	}
	return 1.0
}

func band(score float64) string {
	switch {
	case score >= 9.0:
		return "critical"
	case score >= 7.0:
		return "high"
	case score >= 4.0:
		return "medium"
	default:
		return "low"
	}
}

func round2(v float64) float64 {
	return float64(int(v*100+0.5)) / 100
}
