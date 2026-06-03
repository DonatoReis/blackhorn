package risk

import (
	"strconv"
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
	Total       float64       `json:"total"`
	Band        string        `json:"band"`
	CvssBase    float64       `json:"cvss_base"`
	EpssF       float64       `json:"epss_factor"`
	AssetCrit   float64       `json:"asset_criticality"`
	ExposureF   float64       `json:"exposure_factor"`
	ConfDiv     float64       `json:"confidence_divisor"`
	Explanation string        `json:"explanation"`
	Factors     []ScoreFactor `json:"factors"`
}

type ScoreFactor struct {
	Name        string  `json:"name"`
	Value       float64 `json:"value"`
	Impact      string  `json:"impact"`
	Explanation string  `json:"explanation"`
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
		return ScoreResult{
			Total:       0,
			Band:        "info",
			CvssBase:    0,
			Explanation: "Severity info is informational and does not create actionable risk.",
			Factors: []ScoreFactor{{
				Name:        "severity",
				Value:       0,
				Impact:      "neutral",
				Explanation: "Informational findings are tracked for context but scored as zero risk.",
			}},
		}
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
		Total:       round2(total),
		Band:        band(total),
		CvssBase:    cvss,
		EpssF:       epssF,
		AssetCrit:   assetCrit,
		ExposureF:   exposureF,
		ConfDiv:     confDiv,
		Explanation: scoreExplanation(input, cvss, epssF, assetCrit, exposureF, confDiv, total),
		Factors:     scoreFactors(input, cvss, epssF, assetCrit, exposureF, confDiv),
	}
}

func scoreExplanation(input ScoreInput, cvss, epssF, assetCrit, exposureF, confDiv, total float64) string {
	parts := []string{
		"Risk score combines severity baseline, CVE likelihood heuristic, asset criticality, exposure and finding confidence.",
		"Severity " + strings.ToLower(input.Severity) + " maps to CVSS baseline " + formatFactor(cvss) + ".",
	}
	if len(input.CveIDs) > 0 {
		parts = append(parts, "CVE evidence increases likelihood factor to "+formatFactor(epssF)+".")
	} else {
		parts = append(parts, "No CVE ID was present, so likelihood uses conservative severity-based factor "+formatFactor(epssF)+".")
	}
	if assetCrit > 1 {
		parts = append(parts, "Asset value matched sensitive business terms, raising criticality to "+formatFactor(assetCrit)+".")
	} else {
		parts = append(parts, "Asset criticality stayed neutral at "+formatFactor(assetCrit)+".")
	}
	if exposureF > 1 {
		parts = append(parts, "Edge-facing exposure doubled the risk contribution.")
	}
	if confDiv > 1 {
		parts = append(parts, "Confidence "+strings.ToLower(input.Confidence)+" discounts the final score with divisor "+formatFactor(confDiv)+".")
	} else if confDiv < 1 {
		parts = append(parts, "Confirmed evidence amplifies the final score with divisor "+formatFactor(confDiv)+".")
	}
	parts = append(parts, "Final score is "+formatFactor(round2(total))+" and maps to "+band(total)+" risk.")
	return strings.Join(parts, " ")
}

func scoreFactors(input ScoreInput, cvss, epssF, assetCrit, exposureF, confDiv float64) []ScoreFactor {
	cveImpact := "conservative"
	cveExplanation := "No CVE ID was present; likelihood was inferred from severity."
	if len(input.CveIDs) > 0 {
		cveImpact = "amplifies"
		cveExplanation = "CVE IDs were present; likelihood was raised by severity tier."
	}
	exposureImpact := "neutral"
	exposureExplanation := "Asset was not marked edge-facing."
	if exposureF > 1 {
		exposureImpact = "amplifies"
		exposureExplanation = "Edge-facing assets are reachable from broader attack surface."
	}
	confImpact := "neutral"
	if confDiv > 1 {
		confImpact = "discounts"
	} else if confDiv < 1 {
		confImpact = "amplifies"
	}
	return []ScoreFactor{
		{Name: "severity", Value: cvss, Impact: "baseline", Explanation: "Severity maps to a CVSS-like baseline."},
		{Name: "likelihood", Value: epssF, Impact: cveImpact, Explanation: cveExplanation},
		{Name: "asset_criticality", Value: assetCrit, Impact: factorImpact(assetCrit), Explanation: "Sensitive asset names raise business impact."},
		{Name: "exposure", Value: exposureF, Impact: exposureImpact, Explanation: exposureExplanation},
		{Name: "confidence", Value: confDiv, Impact: confImpact, Explanation: "Lower confidence discounts risk; confirmed confidence amplifies slightly."},
	}
}

func factorImpact(value float64) string {
	if value > 1 {
		return "amplifies"
	}
	if value < 1 {
		return "discounts"
	}
	return "neutral"
}

func formatFactor(value float64) string {
	text := strings.TrimRight(strings.TrimRight(fmtFloat(value), "0"), ".")
	if text == "" {
		return "0"
	}
	return text
}

func fmtFloat(value float64) string {
	return strconv.FormatFloat(value, 'f', 2, 64)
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
