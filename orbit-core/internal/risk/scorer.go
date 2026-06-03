package risk

import (
	"strings"
)

// Score calcula o risk score de um finding.
type ScoreInput struct {
	Severity     string
	CveIDs       []string
	Confidence   string
	AssetValue   string
	AssetType    string
	IsEdgeFacing bool
}

type ScoreResult struct {
	Total     float64
	Band      string
	CvssBase  float64
	EpssF     float64
	AssetCrit float64
	ExposureF float64
	ConfDiv   float64
}

// Score calcula o risk score (0–10).
//
// Fórmula: (cvss × epss × assetCrit × exposureF) / confDiv
//
// Confiança afeta confDiv:
//   - "confirmed" → 0.85 (amplifica ligeiramente: certeza técnica aumenta risco real)
//   - "high"      → 1.0  (neutro — linha de base)
//   - "medium"    → 1.3  (desconto 23%)
//   - "low"       → 1.8  (desconto 44%)
//
// Severity "info" retorna score 0 — não é um risco acionável.
func Score(input ScoreInput) ScoreResult {
	// Severity "info" não é risco acionável — score zero imediatamente
	if strings.ToLower(input.Severity) == "info" {
		return ScoreResult{Total: 0, Band: "info", CvssBase: 0}
	}

	cvss := severityToCVSS(input.Severity)
	epssF := epssHeuristic(input.CveIDs, input.Severity)
	assetCrit := assetCriticality(input.AssetValue, input.AssetType)

	// Exposição: edge assets têm peso 2x
	exposureF := 1.0
	if input.IsEdgeFacing {
		exposureF = 2.0
	}

	// Confiança: modifica o divisor — valores < 1.0 amplificam, > 1.0 reduzem
	confDiv := 1.0
	switch strings.ToLower(input.Confidence) {
	case "confirmed":
		confDiv = 0.85 // certeza técnica → amplifica ligeiramente
	case "high":
		confDiv = 1.0
	case "medium":
		confDiv = 1.3
	case "low":
		confDiv = 1.8
	default:
		confDiv = 1.2 // unknown → leve desconto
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
	case "info":
		return 0.0
	default:
		return 0.5
	}
}

func epssHeuristic(cveIDs []string, severity string) float64 {
	if len(cveIDs) > 0 {
		// CVE presente: assume EPSS médio-alto baseado na severidade
		switch strings.ToLower(severity) {
		case "critical":
			return 0.7
		case "high":
			return 0.5
		default:
			return 0.3
		}
	}
	// Sem CVE: heurística conservadora baseada na severidade
	switch strings.ToLower(severity) {
	case "critical":
		return 0.5
	case "high":
		return 0.35
	case "medium":
		return 0.2
	case "low":
		return 0.1
	default:
		return 0.05
	}
}

func assetCriticality(value, assetType string) float64 {
	v := strings.ToLower(value)
	highCrit := []string{
		"login", "auth", "admin", "pay", "payment", "checkout",
		"account", "oauth", "sso", "api/v", "signup", "register",
		"password", "credential", "token", "secret",
	}
	medCrit := []string{
		"app", "portal", "dashboard", "api", "internal",
		"staging", "dev", "beta", "test", "uat",
	}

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

// band converte score numérico em label de risco.
// "info" é tratado antes de chegar aqui (score = 0 → "info").
func band(score float64) string {
	switch {
	case score >= 9.0:
		return "critical"
	case score >= 7.0:
		return "high"
	case score >= 4.0:
		return "medium"
	case score > 0:
		return "low"
	default:
		return "info"
	}
}

func round2(v float64) float64 {
	return float64(int(v*100+0.5)) / 100
}
