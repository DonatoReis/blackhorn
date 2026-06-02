package modules

import (
	"encoding/json"
	"strings"
	"time"
)

type NucleiModule struct{}

type nucleiResult struct {
	TemplateID string `json:"template-id"`
	Info       struct {
		Name        string   `json:"name"`
		Severity    string   `json:"severity"`
		Description string   `json:"description"`
		Remediation string   `json:"remediation"`
		Reference   []string `json:"reference"`
		CveID       []string `json:"cve-id"`
		CweID       []string `json:"cwe-id"`
		Tags        []string `json:"tags"`
		CVSS        *struct {
			Score float64 `json:"score"`
		} `json:"classification"`
	} `json:"info"`
	Host      string   `json:"host"`
	MatchedAt string   `json:"matched-at"`
	Request   string   `json:"request"`
	Response  string   `json:"response"`
	CurlCmd   string   `json:"curl-command"`
	Extracted []string `json:"extracted-results"`
	Type      string   `json:"type"` // http, dns, network, etc.
}

func (m *NucleiModule) ID() string           { return "web.nuclei" }
func (m *NucleiModule) Name() string         { return "nuclei" }
func (m *NucleiModule) BinaryName() string   { return "nuclei" }
func (m *NucleiModule) Intensity() Intensity { return IntensityStandard }

func (m *NucleiModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *NucleiModule) Produces() []ContextKey      { return []ContextKey{KeyFindings} }

func (m *NucleiModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	// Tags base + tech-specific derivadas das tecnologias detectadas pelo httpx/whatweb
	baseTags := "cve,misconfig,exposure,default-login,takeover,tech,panel"
	tags := baseTags + nucleiTechTags(ctx.Technologies)

	args := []string{
		"-list", StdinFilePlaceholder,
		"-j", "-silent",
		"-s", "low,medium,high,critical",
		"-tags", tags,
		"-exclude-tags", "dos,intrusive",    // exclui DoS e testes intrusivos em todos os perfis
		"-rl", rateLimitArg(ctx, 50),
		"-bs", "25",                          // batch size: 25 targets por worker
		"-c", "10",                           // 10 workers paralelos
		"-up",                                // update templates antes de rodar (nuclei v3+)
		"-stats",                             // progresso no stderr (não polui stdout JSON)
		"-fr",                                // follow-redirects: segue redirects em templates HTTP
		"-timeout", "15",                     // timeout por request (segundos)
	}

	// Perfil aggressive → inclui templates de fuzzing controlado
	if ctx.Profile == "aggressive" {
		args = append(args, "-tags", "fuzz,fuzzing")
	}

	return &Command{
		Binary:       "nuclei",
		Args:         args,
		WorkDir:      moduleWorkDir(ctx, "nuclei"),
		Timeout:      30 * time.Minute,
		RateLimitKey: "nuclei_global",
	}, nil
}

// nucleiTechTags deriva tags de tecnologia para o nuclei a partir das techs detectadas.
// Retorna string vazia ou ",tag1,tag2" para concatenar com as tags base.
func nucleiTechTags(technologies []string) string {
	// Mapeamento: substring em tech → tag nuclei
	techMap := []struct {
		pattern string
		tag     string
	}{
		{"wordpress", "wordpress"},
		{"wp-", "wordpress"},
		{"joomla", "joomla"},
		{"drupal", "drupal"},
		{"magento", "magento"},
		{"spring", "spring"},
		{"java", "java"},
		{"tomcat", "tomcat"},
		{"php", "php"},
		{"nginx", "nginx"},
		{"apache", "apache"},
		{"jenkins", "jenkins"},
		{"gitlab", "gitlab"},
		{"grafana", "grafana"},
		{"laravel", "laravel"},
		{"django", "django"},
		{"rails", "rails"},
		{"iis", "iis"},
		{"sharepoint", "sharepoint"},
	}

	seen := make(map[string]struct{})
	var extra []string
	for _, tech := range technologies {
		lower := strings.ToLower(tech)
		for _, tm := range techMap {
			if _, dup := seen[tm.tag]; !dup && strings.Contains(lower, tm.pattern) {
				seen[tm.tag] = struct{}{}
				extra = append(extra, tm.tag)
			}
		}
	}
	if len(extra) == 0 {
		return ""
	}
	return "," + strings.Join(extra, ",")
}

func (m *NucleiModule) ParseLine(line string) (*Output, error) {
	if line == "" || !strings.HasPrefix(line, "{") {
		return nil, nil
	}
	var r nucleiResult
	if err := json.Unmarshal([]byte(line), &r); err != nil {
		return nil, nil
	}

	// Confidence: CVE com CVSS > 7 → high; só CVE → high; template verificado → medium
	confidence := "medium"
	hasCVE := len(r.Info.CveID) > 0
	if hasCVE {
		confidence = "high"
		if r.Info.CVSS != nil && r.Info.CVSS.Score >= 9.0 {
			confidence = "confirmed" // CVSS crítico: alta certeza
		}
	}

	cveIDs := r.Info.CveID
	if cveIDs == nil {
		cveIDs = []string{}
	}
	cweIDs := r.Info.CweID
	if cweIDs == nil {
		cweIDs = []string{}
	}

	// Inclui extracted-results na descrição quando há dados capturados
	desc := r.Info.Description
	if len(r.Extracted) > 0 && desc != "" {
		desc += "\n\nExtracted: " + strings.Join(r.Extracted, ", ")
	} else if len(r.Extracted) > 0 {
		desc = "Extracted: " + strings.Join(r.Extracted, ", ")
	}

	return &Output{
		Type: OutputFinding,
		Finding: &RawFinding{
			Title:       r.Info.Name,
			Description: desc,
			Severity:    r.Info.Severity,
			Host:        r.Host,
			TemplateID:  r.TemplateID,
			CveIDs:      cveIDs,
			CweIDs:      cweIDs,
			Confidence:  confidence,
			Remediation: r.Info.Remediation,
			References:  r.Info.Reference,
			Tags:        r.Info.Tags,
			Request:     r.Request,
			Response:    truncate(r.Response, 2000),
			Matched:     r.MatchedAt,
		},
	}, nil
}

func (m *NucleiModule) OnComplete(_ *ScanContext, _ []Output) []Output {
	return nil
}

func truncate(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max] + "…"
}
