package confidence

import "strings"

// Source representa a origem de um asset para cálculo de score.
type Source struct {
	ModuleID string
	Passive  bool // true = fonte passiva (whois, cert); false = ativa (dnsx, naabu)
}

// AssetScore calcula um score de confiança 0-100 para um asset.
// Leva em conta:
//   - quantas fontes independentes confirmaram o asset
//   - se alguma fonte é ativa (confirmação direta)
//   - tipo do asset (certificado TLS = alta confiança)
func AssetScore(assetType, value string, sources []Source) int {
	if len(sources) == 0 {
		return 10
	}

	base := 0

	// Bônus por tipo de asset
	switch assetType {
	case "certificate", "dns_record":
		base = 70 // certificados TLS e registros DNS são autoritativos
	case "subdomain":
		base = 40
	case "ip":
		base = 50
	case "port":
		base = 60 // portas são verificadas ativamente pelo naabu
	case "url":
		base = 45
	case "tech":
		base = 55
	default:
		base = 30
	}

	// Bônus por número de fontes independentes
	activeCount := 0
	passiveCount := 0
	for _, s := range sources {
		if s.Passive {
			passiveCount++
		} else {
			activeCount++
		}
	}

	// Cada fonte adicional aumenta confiança
	base += passiveCount * 5
	base += activeCount * 12

	// Bônus por ter pelo menos uma fonte ativa
	if activeCount > 0 {
		base += 15
	}

	// Penalidade para assets de inferência (ex: prefixo www.)
	if assetType == "subdomain" && (strings.HasPrefix(value, "www.") || strings.HasPrefix(value, "mail.")) {
		base -= 5
	}

	if base > 100 {
		base = 100
	}
	if base < 5 {
		base = 5
	}
	return base
}

// FindingScore calcula confiança de um finding.
func FindingScore(severity, confidence string, hasEvidence bool, cvssScore float64) int {
	base := 0

	switch strings.ToLower(confidence) {
	case "high":
		base = 75
	case "medium":
		base = 50
	case "low":
		base = 25
	default:
		base = 40
	}

	// Bônus por severidade (críticos têm mais certeza tipicamente)
	switch strings.ToLower(severity) {
	case "critical":
		base += 10
	case "high":
		base += 5
	}

	// Bônus por evidência coletada
	if hasEvidence {
		base += 15
	}

	// Bônus por CVSS definido
	if cvssScore > 0 {
		base += 10
	}

	if base > 100 {
		base = 100
	}
	return base
}

// Label retorna um label legível para um score.
func Label(score int) string {
	switch {
	case score >= 80:
		return "HIGH"
	case score >= 50:
		return "MEDIUM"
	case score >= 25:
		return "LOW"
	default:
		return "VERY_LOW"
	}
}
