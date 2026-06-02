package modules

import (
	"encoding/json"
	"net/http"
	"net/url"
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
	return &Command{
		Binary: "katana",
		Args: []string{
			"-list", StdinFilePlaceholder,
			"-j", "-silent",
			"-d", "3",             // profundidade de crawl (3 níveis)
			"-jc",                 // JavaScript crawling (extrai URLs de scripts JS)
			"-xhr",                // captura requisições XHR/Fetch — descobre APIs chamadas pelo frontend
			"-kf", "all",         // known files: robots.txt, sitemap.xml, security.txt...
			"-rl", rateLimitArg(ctx, 50), // rate limit global req/s
			"-c", "10",           // concorrência de crawl
			"-timeout", "10",     // timeout por request em segundos
			"-no-sandbox",        // necessário em ambientes sem display (Tauri/Docker)
			"-aff",               // automatic form fill: explora endpoints POST/formulários
			"-ef", "png,jpg,jpeg,gif,svg,ico,woff,woff2,ttf,css,mp4,mp3,avi,mov", // filtro extensões sem valor para pentest
			"-retry", "2",        // 2 retries para páginas instáveis
		},
		WorkDir:      moduleWorkDir(ctx, "katana"),
		Timeout:      10 * time.Minute,
		RateLimitKey: ctx.RootDomain,
	}, nil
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
		// Descarta soft 404: body curto com palavras típicas de página de erro.
		if sc == 200 && isSoftBody(kl.Response.Body) {
			return nil, nil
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
