package modules

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

type KatanaModule struct{}

type katanaLine struct {
	Timestamp string `json:"timestamp"`
	Request   struct {
		Method   string            `json:"method"`
		Endpoint string            `json:"endpoint"`
		Headers  map[string]string `json:"headers"`
	} `json:"request"`
	Response *struct {
		StatusCode int               `json:"status_code"`
		Headers    map[string]string `json:"headers"`
		Body       string            `json:"body"`
	} `json:"response"`
}

func (m *KatanaModule) ID() string           { return "web.katana" }
func (m *KatanaModule) Name() string         { return "katana" }
func (m *KatanaModule) BinaryName() string   { return "katana" }
func (m *KatanaModule) Intensity() Intensity { return IntensityStandard }

func (m *KatanaModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *KatanaModule) Produces() []ContextKey      { return []ContextKey{KeyWebEndpoints, KeyURLs} }

func (m *KatanaModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	moduleID := m.ID()
	return &Command{
		Binary:       "katana",
		Args:         buildKatanaArgs(ctx, moduleID),
		WorkDir:      moduleWorkDir(ctx, "katana"),
		Timeout:      10 * time.Minute,
		RateLimitKey: ctx.RootDomain,
	}, nil
}

func buildKatanaArgs(ctx *ScanContext, moduleID string) []string {
	args := []string{
		"-list", StdinFilePlaceholder,
		"-j", "-silent",
		"-d", strconv.Itoa(optionInt(ctx, moduleID, "depth", 3, 1, 10)),
	}
	if optionBool(ctx, moduleID, "javascript_crawl", true) {
		args = append(args, "-jc")
	}
	if optionBool(ctx, moduleID, "xhr_capture", true) {
		args = append(args, "-xhr")
	}
	if knownFiles := optionString(ctx, moduleID, "known_files", "all"); knownFiles != "none" {
		args = append(args, "-kf", knownFiles)
	}
	args = append(args,
		"-rl", strconv.Itoa(optionInt(ctx, moduleID, "rate_limit", rateLimitValue(ctx, 50), 1, 1000)),
		"-c", strconv.Itoa(optionInt(ctx, moduleID, "concurrency", 10, 1, 100)),
		"-timeout", strconv.Itoa(optionInt(ctx, moduleID, "timeout", 10, 2, 60)),
		"-no-sandbox",
	)
	if optionBool(ctx, moduleID, "form_fill", true) {
		args = append(args, "-aff")
	}
	if excluded := optionString(ctx, moduleID, "excluded_extensions", "png,jpg,jpeg,gif,svg,ico,woff,woff2,ttf,css,mp4,mp3,avi,mov"); excluded != "" {
		args = append(args, "-ef", excluded)
	}
	args = append(args, "-retry", strconv.Itoa(optionInt(ctx, moduleID, "retry", 2, 0, 10)))
	return args
}

func (m *KatanaModule) ParseLine(line string) (*Output, error) {
	if line == "" {
		return nil, nil
	}
	var kl katanaLine
	if err := json.Unmarshal([]byte(line), &kl); err != nil {
		// fallback: linha plana é a URL diretamente
		if len(line) > 8 && (line[:7] == "http://" || line[:8] == "https://") {
			if u, err2 := url.Parse(line); err2 == nil && !isStaticAsset(u.Path) {
				return &Output{Type: OutputURL, Value: line}, nil
			}
		}
		return nil, nil
	}
	endpoint := kl.Request.Endpoint
	if endpoint == "" {
		return nil, nil
	}
	// Filtra assets estáticos (imagens, fontes, CSS) — não há valor para pentest
	if u, err := url.Parse(endpoint); err == nil && isStaticAsset(u.Path) {
		return nil, nil
	}

	props := map[string]any{
		"method": kl.Request.Method,
		"source": "katana",
	}
	if kl.Response != nil {
		sc := kl.Response.StatusCode
		props["status_code"] = sc
		// Descarta respostas não-200 (exceto 201/204) — katana às vezes inclui 404/403/500.
		if sc != 0 && sc != 200 && sc != 201 && sc != 204 {
			return nil, nil
		}
		if sc == 200 {
			// classifyBody usa análise multi-sinal: marcadores de erro, anti-bot, auth wall
			// e razão conteúdo/HTML — mais preciso que isSoftBody simples.
			if soft, _ := classifyBody(kl.Response.Body, nil); soft {
				return nil, nil
			}
			// Auth wall separada: katana pode crawlear forms de login (200 + conteúdo de auth).
			if isAuthWall("", kl.Response.Body) {
				return nil, nil
			}
		}
	}
	// Marca URLs com parâmetros de query — prioritários para arjun/dalfox
	if u, err := url.Parse(endpoint); err == nil && u.RawQuery != "" {
		props["has_params"] = true
	}

	return &Output{
		Type:       OutputURL,
		AssetType:  "url",
		Value:      endpoint,
		Properties: props,
	}, nil
}

func (m *KatanaModule) OnComplete(_ *ScanContext, outputs []Output) []Output {
	return detectSourcemaps(outputs)
}

// detectSourcemaps verifica se arquivos .js descobertos têm sourcemaps expostos.
// Para cada URL .js, testa <url>.map — se retorna 200, emite finding.
func detectSourcemaps(outputs []Output) []Output {
	client := &http.Client{
		Timeout: 6 * time.Second,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	var findings []Output
	seen := make(map[string]struct{})
	checked := 0

	for _, o := range outputs {
		if checked >= 60 {
			break
		}
		v := o.Value
		if !strings.HasSuffix(v, ".js") && !strings.Contains(v, ".js?") {
			continue
		}
		// Normaliza: remove query string antes de adicionar .map
		base := v
		if idx := strings.Index(base, "?"); idx >= 0 {
			base = base[:idx]
		}
		if !strings.HasSuffix(base, ".js") {
			continue
		}
		mapURL := base + ".map"
		if _, dup := seen[mapURL]; dup {
			continue
		}
		seen[mapURL] = struct{}{}
		checked++

		if httpStatusCode(client, mapURL) == 200 {
			host := hostOf(mapURL)
			findings = append(findings, Output{
				Type: OutputFinding,
				Finding: &RawFinding{
					Title: "JavaScript Sourcemap Exposed",
					Description: "The sourcemap file " + mapURL + " is publicly accessible. " +
						"Sourcemaps contain the original TypeScript/ES source code and may " +
						"reveal internal logic, secrets, or unreachable endpoints.",
					Severity:    "medium",
					Host:        host,
					Confidence:  "confirmed",
					Tags:        []string{"sourcemap", "information-disclosure", "javascript"},
					Remediation: "Remove .map files from production deployments or restrict access via web server rules.",
				},
			})
		}
	}
	return findings
}
