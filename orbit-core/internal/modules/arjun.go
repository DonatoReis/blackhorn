package modules

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"
	"time"
)

// ArjunModule descobre parâmetros HTTP ocultos usando arjun (s0md3v/Arjun).
// Invocação: arjun -i <targets-file> -o /dev/stdout -q
// Saída JSON: {"url": "...", "params": {"GET": [...], "POST": [...]}}
//
// Os URLs com parâmetros descobertos são registrados como web_endpoints enriquecidos
// para que dalfox/kxss/nuclei no stage seguinte recebam ?param= nas URLs.
type ArjunModule struct{}

type arjunResult struct {
	URL    string              `json:"url"`
	Params map[string][]string `json:"params"`
}

func (m *ArjunModule) ID() string           { return "web.arjun" }
func (m *ArjunModule) Name() string         { return "arjun" }
func (m *ArjunModule) BinaryName() string   { return "arjun" }
func (m *ArjunModule) Intensity() Intensity { return IntensitySafeActive }

func (m *ArjunModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }

// Produz web_endpoints enriquecidos com parâmetros — consumidos por dalfox/kxss no stage seguinte.
func (m *ArjunModule) Produces() []ContextKey { return []ContextKey{KeyWebEndpoints} }

func (m *ArjunModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	if len(ctx.WebEndpoints) == 0 && ctx.RootDomain == "" {
		return nil, fmt.Errorf("arjun: no target available")
	}
	workDir := moduleWorkDir(ctx, "arjun")
	moduleID := m.ID()
	args := []string{
		"-o", "/dev/stdout",
		"-q",
		"-t", fmt.Sprint(optionInt(ctx, moduleID, "threads", 5, 1, 100)),
		"--rate-limit", fmt.Sprint(optionInt(ctx, moduleID, "rate_limit", rateLimitValue(ctx, 30), 1, 500)),
	}
	if optionBool(ctx, moduleID, "stable", true) {
		args = append(args, "--stable")
	}
	if len(ctx.WebEndpoints) > 1 {
		args = append([]string{"-i", StdinFilePlaceholder}, args...)
	} else {
		args = append([]string{"-u", arjunTarget(ctx)}, args...)
	}
	return &Command{
		Binary:       "arjun",
		Args:         args,
		WorkDir:      workDir,
		Timeout:      time.Duration(optionInt(ctx, moduleID, "command_timeout", 120, 30, 600)) * time.Second,
		RateLimitKey: ctx.RootDomain,
	}, nil
}

func arjunTarget(ctx *ScanContext) string {
	if len(ctx.WebEndpoints) > 0 {
		return ctx.WebEndpoints[0]
	}
	if ctx.RootDomain != "" {
		return "https://" + ctx.RootDomain
	}
	return ctx.RawInput
}

func moduleWorkDir(ctx *ScanContext, name string) string {
	if ctx == nil || ctx.DataDir == "" {
		return ""
	}
	scanID := ctx.ScanID
	if scanID == "" {
		scanID = "manual"
	}
	return filepath.Join(ctx.DataDir, "tmp", name, scanID)
}

func (m *ArjunModule) ParseLine(line string) (*Output, error) {
	line = strings.TrimSpace(line)
	if !strings.HasPrefix(line, "{") {
		return nil, nil
	}

	var result arjunResult
	if err := json.Unmarshal([]byte(line), &result); err != nil {
		return nil, nil
	}
	if len(result.Params) == 0 || result.URL == "" {
		return nil, nil
	}

	// Constrói a URL enriquecida com os parâmetros GET descobertos para alimentar
	// dalfox/kxss no stage seguinte (ex: https://site.com/page?id=FUZZ&token=FUZZ)
	enrichedURL := result.URL
	if getParams, ok := result.Params["GET"]; ok && len(getParams) > 0 {
		sep := "?"
		if strings.Contains(result.URL, "?") {
			sep = "&"
		}
		enrichedURL = result.URL + sep + strings.Join(getParams, "=FUZZ&") + "=FUZZ"
	}

	return &Output{
		Type:      OutputAsset,
		AssetType: "url",
		Value:     enrichedURL,
		Properties: map[string]any{
			"source":       "arjun",
			"params":       result.Params,
			"original_url": result.URL,
		},
	}, nil
}

func (m *ArjunModule) OnComplete(_ *ScanContext, _ []Output) []Output { return nil }

func (m *ArjunModule) RetainOutputHistory() bool { return false }
