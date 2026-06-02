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

	// Cada fonte adicional aumenta confiança (decrescente — 3ª fonte vale menos que a 2ª)
	if passiveCount > 0 {
		base += min(passiveCount*5, 20)
	}
	if activeCount > 0 {
		base += min(activeCount*12, 36)
		base += 15 // bônus flat por ter ao menos uma fonte ativa
	}

	// Penalidade para assets de inferência (ex: prefixo www. por convenção)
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
//
// Escala de confidence:
//   - "confirmed" → evidência técnica direta e inequívoca (HTTP 3xx para host controlado,
//     query GraphQL avaliada, file com conteúdo real em HTTP 200)
//   - "high"      → forte evidência mas não 100% automática (CVE com CVSS alto, hash diferente)
//   - "medium"    → evidência parcial ou requer contexto adicional
//   - "low"       → sinal fraco, necessita verificação manual
//   - "info"      → informativo, sem impacto de segurança direto
func FindingScore(severity, confidence string, hasEvidence bool, cvssScore float64) int {
	base := 0

	switch strings.ToLower(confidence) {
	case "confirmed":
		base = 90 // evidência técnica direta — não há ambiguidade
	case "high":
		base = 75
	case "medium":
		base = 50
	case "low":
		base = 25
	case "info":
		base = 15 // informativo — não é risco direto
	default:
		base = 40
	}

	// Bônus por severidade — críticos/high geralmente têm mais certeza
	// mas o bônus é pequeno: severity não implica confidence
	switch strings.ToLower(severity) {
	case "critical":
		base += 8
	case "high":
		base += 4
	case "info":
		base -= 10 // severity info reduz score: não é um finding acionável
	}

	// Bônus por evidência coletada (request/response capturado)
	if hasEvidence {
		base += 12
	}

	// Bônus por CVSS definido (CVE conhecido)
	if cvssScore >= 9.0 {
		base += 10
	} else if cvssScore >= 7.0 {
		base += 7
	} else if cvssScore > 0 {
		base += 4
	}

	if base > 100 {
		base = 100
	}
	if base < 0 {
		base = 0
	}
	return base
}

// Label retorna um label legível para um score.
func Label(score int) string {
	switch {
	case score >= 85:
		return "CONFIRMED"
	case score >= 70:
		return "HIGH"
	case score >= 45:
		return "MEDIUM"
	case score >= 20:
		return "LOW"
	default:
		return "VERY_LOW"
	}
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
