package modules

import (
	"encoding/json"
	"strings"
	"time"
)

// WpscanModule varre instalações WordPress usando wpscan.
// Invocação: wpscan --url <url> --format json --no-banner
// Só executa se o target responde como WordPress (verificado via httpx tech detection).
type WpscanModule struct{}

type wpscanVuln struct {
	Title      string `json:"title"`
	FixedIn    string `json:"fixed_in"`
	References struct {
		CVEIDS []string `json:"cve"`
		URL    []string `json:"url"`
	} `json:"references"`
}

type wpscanResult struct {
	MainTheme *struct {
		Slug            string       `json:"slug"`
		Vulnerabilities []wpscanVuln `json:"vulnerabilities"`
	} `json:"main_theme"`
	Plugins map[string]struct {
		Version struct {
			Number string `json:"number"`
		} `json:"version"`
		Vulnerabilities []wpscanVuln `json:"vulnerabilities"`
	} `json:"plugins"`
	Version *struct {
		Number          string       `json:"number"`
		Vulnerabilities []wpscanVuln `json:"vulnerabilities"`
	} `json:"version"`
}

func (m *WpscanModule) ID() string           { return "web.wpscan" }
func (m *WpscanModule) Name() string         { return "wpscan" }
func (m *WpscanModule) BinaryName() string   { return "wpscan" }
func (m *WpscanModule) Intensity() Intensity { return IntensityStandard }

func (m *WpscanModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *WpscanModule) Produces() []ContextKey      { return []ContextKey{KeyFindings} }

func (m *WpscanModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	// Target: primeiro endpoint com WordPress detectado, ou root domain
	target := ctx.RootDomain
	for _, ep := range ctx.WebEndpoints {
		if strings.Contains(strings.ToLower(ep), "wp-") || strings.Contains(ep, "wordpress") {
			target = ep
			break
		}
	}
	if target == "" {
		target = ctx.RootDomain
	}
	target = normalizeWpscanURL(target)
	args := []string{
		"--url", target,
		"--format", "json",
		"--no-banner",
		"--no-update",
		"--disable-tls-checks",
		"-e", "vp,vt,tt,cb,dbe,u,m", // enumerate: vulnerable plugins, themes, timthumbs, config backups, db exports, users, media
		"--plugins-detection", "passive", // passive detection evita requests barulhentos; aggresive no modo deep
	}
	// Perfil aggressive → detecção agressiva de plugins (mais requests, maior cobertura)
	if ctx != nil && ctx.Profile == "aggressive" {
		for i, a := range args {
			if a == "passive" {
				args[i] = "aggressive"
				break
			}
		}
	}
	return &Command{
		Binary:         "wpscan",
		Args:           args,
		WorkDir:        moduleWorkDir(ctx, "wpscan"),
		Timeout:        15 * time.Minute,
		AllowExitCodes: []int{4},
	}, nil
}

func normalizeWpscanURL(target string) string {
	target = strings.TrimSpace(target)
	if target == "" || strings.HasPrefix(target, "http://") || strings.HasPrefix(target, "https://") {
		return target
	}
	return "https://" + target
}

// ParseLine retorna nil — wpscan emite um único JSON grande ao terminar.
func (m *WpscanModule) ParseLine(_ string) (*Output, error) { return nil, nil }

// OnComplete processa o JSON completo via ctx.RawOutput (preenchido pelo runner).
func (m *WpscanModule) OnComplete(ctx *ScanContext, _ []Output) []Output {
	if ctx == nil || ctx.RawOutput == "" {
		return nil
	}
	return parseWpscanJSON(ctx.RawOutput)
}

// parseWpscanJSON processa o JSON completo do wpscan e retorna os findings.
// Chamado pelo executor via saída concatenada quando o módulo termina.
func parseWpscanJSON(raw string) []Output {
	// wpscan emite um único JSON grande — encontra o objeto
	start := strings.Index(raw, "{")
	if start < 0 {
		return nil
	}
	raw = raw[start:]

	var result wpscanResult
	if err := json.Unmarshal([]byte(raw), &result); err != nil {
		return nil
	}

	var outputs []Output

	// Vulnerabilidades no WordPress core
	if result.Version != nil {
		for _, v := range result.Version.Vulnerabilities {
			outputs = append(outputs, wpscanVulnToOutput(v, "WordPress "+result.Version.Number))
		}
	}

	// Vulnerabilidades em plugins
	for name, plugin := range result.Plugins {
		for _, v := range plugin.Vulnerabilities {
			outputs = append(outputs, wpscanVulnToOutput(v, "WP Plugin: "+name))
		}
	}

	// Vulnerabilidades no tema
	if result.MainTheme != nil {
		for _, v := range result.MainTheme.Vulnerabilities {
			outputs = append(outputs, wpscanVulnToOutput(v, "WP Theme: "+result.MainTheme.Slug))
		}
	}

	return outputs
}

func wpscanVulnToOutput(v wpscanVuln, component string) Output {
	refs := make([]string, 0, len(v.References.URL))
	refs = append(refs, v.References.URL...)

	return Output{
		Type: OutputFinding,
		Finding: &RawFinding{
			Title:       v.Title,
			Description: "Component: " + component + ". Fixed in: " + v.FixedIn,
			Severity:    "high",
			Confidence:  "high",
			CveIDs:      v.References.CVEIDS,
			References:  refs,
			Tags:        []string{"wordpress", "wpscan", "cms"},
		},
	}
}
