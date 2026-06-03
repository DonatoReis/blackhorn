package modules

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"
)

// WhatwebModule faz fingerprinting de tecnologias usando WhatWeb (Ruby).
// Invocação: whatweb --log-json=- --no-errors -q <targets>
//
// O WhatWeb emite um único array JSON multilinha com todos os resultados:
//
//	[
//	{"target":"...", "http_status":200, "plugins":{...}}
//	,
//	{"target":"...", ...}
//	]
//
// ParseLine acumula via RawOutput — OnComplete parseia o array completo.
type WhatwebModule struct{}

type whatwebEntry struct {
	Target     string `json:"target"`
	HTTPStatus int    `json:"http_status"`
	Plugins    map[string]struct {
		Version []string `json:"version"`
		String  []string `json:"string"`
	} `json:"plugins"`
}

func (m *WhatwebModule) ID() string           { return "web.whatweb" }
func (m *WhatwebModule) Name() string         { return "whatweb" }
func (m *WhatwebModule) BinaryName() string   { return "whatweb" }
func (m *WhatwebModule) Intensity() Intensity { return IntensitySafeActive }

func (m *WhatwebModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *WhatwebModule) Produces() []ContextKey      { return []ContextKey{KeyTechnologies} }

func (m *WhatwebModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	targets := buildWhatwebTargets(ctx)
	moduleID := m.ID()
	args := []string{
		"--log-json=-",
		"--no-errors",
		"-q",
		"--max-threads", strconv.Itoa(optionInt(ctx, moduleID, "max_threads", 10, 1, 100)),
		"--open-timeout", strconv.Itoa(optionInt(ctx, moduleID, "open_timeout", 10, 1, 60)),
		"--read-timeout", strconv.Itoa(optionInt(ctx, moduleID, "read_timeout", 10, 1, 60)),
	}
	args = append(args, targets...)
	return &Command{
		Binary:       "whatweb",
		Args:         args,
		Timeout:      10 * time.Minute,
		RateLimitKey: "whatweb_global",
	}, nil
}

func buildWhatwebTargets(ctx *ScanContext) []string {
	const maxTargets = 50
	seen := make(map[string]bool)
	var targets []string
	add := func(t string) {
		if t != "" && !seen[t] && len(targets) < maxTargets {
			seen[t] = true
			targets = append(targets, t)
		}
	}
	for _, ep := range ctx.WebEndpoints {
		add(ep)
	}
	for _, s := range ctx.Subdomains {
		add("https://" + s)
	}
	if ctx.RootDomain != "" {
		add("https://" + ctx.RootDomain)
	}
	if len(targets) == 0 && ctx.RawInput != "" {
		add(ctx.RawInput)
	}
	return targets
}

// ParseLine é no-op: whatweb emite um array JSON multilinha.
// OnComplete parseia o RawOutput completo.
func (m *WhatwebModule) ParseLine(_ string) (*Output, error) { return nil, nil }

func (m *WhatwebModule) OnComplete(ctx *ScanContext, _ []Output) []Output {
	raw := strings.TrimSpace(ctx.RawOutput)
	if raw == "" || raw == "[]" {
		return nil
	}

	var entries []whatwebEntry
	if err := json.Unmarshal([]byte(raw), &entries); err != nil {
		return nil
	}

	var outputs []Output
	for _, entry := range entries {
		if entry.Target == "" || len(entry.Plugins) == 0 {
			continue
		}
		techs := make(map[string]string, len(entry.Plugins))
		for name, p := range entry.Plugins {
			if len(p.Version) > 0 {
				techs[name] = p.Version[0]
			} else {
				techs[name] = ""
			}
		}
		outputs = append(outputs, Output{
			Type:      OutputTech,
			AssetType: "url",
			Value:     entry.Target,
			Properties: map[string]any{
				"source":       "whatweb",
				"technologies": techs,
			},
		})
	}

	// Emite findings para versões EOL encontradas
	for _, o := range outputs {
		techs, ok := o.Properties["technologies"].(map[string]string)
		if !ok {
			continue
		}
		for tech, version := range techs {
			minVersion, known := knownEOLVersions[tech]
			if !known || version == "" {
				continue
			}
			if isVersionOlder(version, minVersion) {
				outputs = append(outputs, Output{
					Type: OutputFinding,
					Finding: &RawFinding{
						Title:       "Outdated " + tech + " Version Detected",
						Description: tech + " version " + version + " detected on " + o.Value + ". This version may be End-of-Life and lack security patches.",
						Severity:    "medium",
						Host:        o.Value,
						Confidence:  "medium",
						Tags:        []string{"outdated", "tech", strings.ToLower(tech)},
						Remediation: "Upgrade " + tech + " to a currently supported version (>= " + minVersion + ").",
					},
				})
			}
		}
	}

	return outputs
}

func (m *WhatwebModule) RetainOutputHistory() bool { return false }

func (m *WhatwebModule) RetainRawOutput() bool { return true }

// knownEOLVersions: versão mínima suportada por tecnologia.
// Versões ABAIXO do mínimo recebem finding "outdated".
// Bootstrap atualizado: 4.0 → 5.0 (4.x ainda recebe patches de segurança ocasionais
// mas não é mais mantido ativamente desde 2023).
var knownEOLVersions = map[string]string{
	"PHP":       "8.1.0",
	"WordPress": "6.4.0",
	"Drupal":    "10.0.0",
	"Joomla":    "4.0.0",
	"jQuery":    "3.0.0",
	"Bootstrap": "5.0.0",
	"Apache":    "2.4.0",
	"nginx":     "1.24.0",
}

// isVersionOlder compara versões semânticas (major.minor.patch).
// Normaliza para 3 partes preenchendo com 0.
// "2.4.58" vs "2.4" → false (2.4.58 >= 2.4.0)
// "8.0.30" vs "8.1" → true (8.0 < 8.1)
func isVersionOlder(detected, minimum string) bool {
	dParts := versionParts(detected)
	mParts := versionParts(minimum)
	for i := 0; i < 3; i++ {
		d := dParts[i]
		mn := mParts[i]
		if d < mn {
			return true
		}
		if d > mn {
			return false
		}
	}
	return false // versões iguais — não é older
}

// versionParts divide versão semântica em 3 inteiros (major, minor, patch).
// Strings como "8.1" viram [8, 1, 0]; "3.6.4-rc1" → [3, 6, 4].
func versionParts(version string) [3]int {
	raw := strings.SplitN(version, ".", 4)
	var out [3]int
	for i := 0; i < 3 && i < len(raw); i++ {
		out[i] = versionNum(raw[i])
	}
	return out
}

func versionNum(s string) int {
	n := 0
	for _, c := range s {
		if c >= '0' && c <= '9' {
			n = n*10 + int(c-'0')
		} else {
			break
		}
	}
	return n
}
